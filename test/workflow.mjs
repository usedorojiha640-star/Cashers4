import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { quote } from '../src/math.mjs';
import { cashCodes, referenceRates } from '../src/config.mjs';
import { api } from '../server/api.mjs';

test('forward and reverse calculations preserve the two percentages and cover the target', () => {
  const cases = [
    ['sell', 'USD', '1 000', 1025],
    ['buy', 'USD', '1 000', 970],
    ['buy', 'USD', '150,50', 145.99],
  ];
  for (const [side, cash, value, expected] of cases) {
    const result = quote({ side, cash, field: 'send', value, fx: 1 });
    assert.equal(result.received, expected);
    assert.equal(Math.round((result.base + result.adjustment) * 100), Math.round(expected * 100));
  }
  for (const cash of cashCodes) {
    for (const side of ['sell', 'buy']) {
      const fx = referenceRates.fx[cash];
      const direct = quote({ side, cash, field: 'send', value: '250,50', fx });
      const expected = side === 'sell' ? 250.5 * fx * 1.025 : 250.5 * .97 / fx;
      assert.ok(Math.abs(direct.received - expected) < .01);
      const reverse = quote({ side, cash, field: 'receive', value: '10000', fx });
      const recalculated = quote({ side, cash, field: 'send', value: String(reverse.sent), fx });
      assert.equal(recalculated.received, reverse.received);
      assert.ok(reverse.received >= 10_000);
    }
  }
  assert.throws(() => quote({ side: 'sell', cash: 'USD', field: 'send', value: '1.009', fx: 1 }));
  assert.throws(() => quote({ side: 'sell', cash: 'USD', field: 'send', value: '0', fx: 1 }));
});

test('one quote becomes one order, then an approved review and an anonymous entry', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
  const env = {
    ADMIN_KEY: 'test-operator-key',
    DB: {
      prepare(statement) {
        const query = sqlite.prepare(statement);
        return {
          bind(...args) {
            return {
              first: () => query.get(...args),
              all: () => ({ results: query.all(...args) }),
              run: () => ({ meta: query.run(...args) }),
            };
          },
        };
      },
    },
  };
  async function send(path, data, admin = false) {
    const headers = {};
    if (data) headers['Content-Type'] = 'application/json';
    if (admin) headers.Authorization = 'Bearer ' + env.ADMIN_KEY;
    const response = await api(new Request('https://cashers.example/api/' + path, {
      method: data ? 'POST' : 'GET', headers, body: data ? JSON.stringify(data) : undefined,
    }), env);
    return { status: response.status, data: await response.json() };
  }

  assert.equal((await send('admin/list')).status, 401);
  assert.equal((await send('cities')).data.length, 4);
  const input = {
    key: crypto.randomUUID(), side: 'sell', cash: 'USD', field: 'send',
    value: '1000', fx: 1, city: 'Варшава', network: 'TRC-20',
  };
  const first = await send('order', input);
  assert.equal(first.status, 201);
  assert.equal(first.data.snapshot.received, 1025);
  assert.equal((await send('order', input)).data.id, first.data.id);
  assert.equal((await send('admin/list', undefined, true)).data.orders.length, 1);
  assert.equal((await send('order?key=' + crypto.randomUUID())).status, 404);
  assert.equal((await send('order', { ...input, key: crypto.randomUUID(), fx: 2 })).status, 409);

  const id = first.data.id;
  const offer = 'Встреча в Варшаве. Сумма 1 025 USD.';
  assert.equal((await send('admin/order', { id, status: 'confirmed', offer }, true)).status, 200);
  const status = await send('order?key=' + input.key);
  assert.equal(status.data.offer, offer);
  assert.equal(status.data.status, 'confirmed');
  assert.equal(status.data.invite, null);

  assert.equal((await send('admin/order', { id, status: 'done', offer, publish: true }, true)).status, 200);
  const closed = await send('order?key=' + input.key);
  assert.ok(closed.data.invite);
  assert.equal((await send('activity')).data.entries.length, 0);
  sqlite.prepare("UPDATE orders SET completed=datetime('now','-2 hours') WHERE id=?").run(id);
  const activity = await send('activity');
  assert.deepEqual(Object.keys(activity.data.entries[0]).sort(), ['band', 'cash', 'day', 'side']);
  assert.equal(activity.data.stats.count, 1);
  assert.equal((await send('admin/activity', { id, publish: false }, true)).status, 200);
  assert.equal((await send('activity')).data.entries.length, 0);

  const invite = closed.data.invite;
  assert.equal((await send('review-context?key=' + invite)).data.city, 'Варшава');
  const review = { name: 'Проверка', city: 'Берлин', side: 'buy', body: 'Тестовый комментарий для проверки модерации.', stars: 5, invite };
  assert.equal((await send('review', review)).status, 201);
  assert.equal((await send('review', review)).status, 409);
  assert.deepEqual((await send('reviews')).data, []);
  const pending = (await send('admin/list', undefined, true)).data.reviews[0];
  assert.equal(pending.city, 'Варшава');
  assert.equal(pending.side, 'sell');
  assert.equal(pending.verified, 1);
  assert.equal((await send('admin/review', { id: pending.id, state: 'published', reply: 'Спасибо!' }, true)).status, 200);
  assert.equal((await send('reviews')).data[0].reply, 'Спасибо!');
  assert.equal((await send('admin/review', { id: pending.id, state: 'hidden' }, true)).status, 200);
  assert.deepEqual((await send('reviews')).data, []);

  assert.equal((await send('admin/city', {
    city: 'Варшава', currency: 'PLN', country: 'Польша', aliases: 'Warszawa',
    lat: 52.23, lon: 21.01, active: false, conditions: '',
  }, true)).status, 200);
  assert.equal((await send('order', { ...input, key: crypto.randomUUID() })).status, 400);
  sqlite.close();
});
