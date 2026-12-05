import { quote } from '../src/math.mjs';
import { cashCodes, defaultCities, networks, referenceRates } from '../src/config.mjs';
import { exchangeRates } from './rates.mjs';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const orderId = /^CA-[A-F0-9]{14}$/;
const encoder = new TextEncoder();
const json = (body, status = 200) => Response.json(body, {
  status,
  headers: {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  },
});
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const error = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

async function authorize(request, secret) {
  const submitted = request.headers.get('Authorization') || '';
  if (!secret || submitted.length > 512 || !submitted.startsWith('Bearer ')) return false;
  const [expected, actual] = await Promise.all(['Bearer ' + secret, submitted].map(
    value => crypto.subtle.digest('SHA-256', encoder.encode(value))
  ));
  const left = new Uint8Array(expected);
  const right = new Uint8Array(actual);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

async function readJson(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') {
    error('Ожидается JSON.', 415);
  }
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) error('Недопустимый источник запроса.', 403);
  if (Number(request.headers.get('Content-Length')) > 8192) error('Запрос слишком длинный.', 413);
  const reader = request.body?.getReader();
  if (!reader) error('Заполните форму.');
  let size = 0;
  let text = '';
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8192) {
      await reader.cancel();
      error('Запрос слишком длинный.', 413);
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // Invalid bodies receive the same response regardless of the parse error.
  }
  error('Проверьте данные формы.');
}

async function restrictIntake(request, sql, kind, limit) {
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip) return;
  const window = Math.floor(Date.now() / 1_800_000);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(window + ':' + ip)));
  const bucket = kind + ':' + Array.from(digest, number => number.toString(16).padStart(2, '0')).join('');
  await sql('DELETE FROM intake WHERE window < ?', window - 1).run();
  const result = await sql(
    'INSERT INTO intake(bucket,window,count) VALUES(?,?,1) ON CONFLICT(bucket,window) DO UPDATE SET count=count+1 WHERE count<?',
    bucket, window, limit,
  ).run();
  if (!result.meta.changes) error('Слишком много заявок. Попробуйте позже.', 429);
}

function publicOrder(order) {
  return {
    id: order.id,
    snapshot: JSON.parse(order.snapshot),
    status: order.status,
    offer: order.offer,
    invite: order.invite,
    created: order.created,
  };
}

export async function api(request, env) {
  try {
    const url = new URL(request.url);
    const route = request.method + ' ' + url.pathname;
    const requestId = url.searchParams.get('key') || '';
    if (route === 'GET /api/rates') return json(await exchangeRates());
    if (route === 'GET /api/status') return json({ forms: Boolean(env.DB) });

    if (url.pathname.startsWith('/api/admin/') && !await authorize(request, env.ADMIN_KEY)) {
      return json({ error: 'Введите ключ оператора.' }, 401);
    }
    if (!env.DB) {
      if (route === 'GET /api/cities') return json(defaultCities);
      if (route === 'GET /api/activity') return json({ entries: [], stats: null });
      if (route === 'GET /api/reviews') return json([]);
      return json({ error: 'Хранилище заявок и отзывов ещё не подключено.' }, 503);
    }

    const sql = (statement, ...parameters) => env.DB.prepare(statement).bind(...parameters);
    const all = async (statement, ...parameters) => (await sql(statement, ...parameters).all()).results;

    if (route === 'GET /api/cities') {
      return json(await all('SELECT * FROM locations ORDER BY active DESC, city'));
    }
    if (route === 'GET /api/reviews') {
      return json(await all(
        "SELECT id,name,city,side,stars,body,reply,verified,created FROM reviews WHERE state='published' ORDER BY created DESC,id DESC",
      ));
    }
    if (route === 'GET /api/activity') {
      const completed = await all(
        "SELECT snapshot,completed FROM orders WHERE status='done' AND publish=1 AND completed<=datetime('now','-1 hour') ORDER BY completed DESC,id LIMIT 30",
      );
      const entries = completed.map(row => {
        const { side, cash, usd } = JSON.parse(row.snapshot);
        const band = usd < 1000 ? 'до 1 000' : usd < 10_000 ? '1 000–10 000' : 'от 10 000';
        return { side, cash, band, day: row.completed.slice(0, 10) };
      });
      const { count } = await sql(
        "SELECT COUNT(*) AS count FROM orders WHERE status='done' AND publish=1 AND completed BETWEEN datetime('now','-30 days') AND datetime('now','-1 hour')",
      ).first();
      return json({ entries, stats: count ? { count, days: 30 } : null });
    }
    if (route === 'GET /api/order') {
      if (!uuid.test(requestId)) error('Ссылка на заявку недействительна.', 404);
      const order = await sql('SELECT * FROM orders WHERE request_key=?', requestId).first();
      if (!order) error('Заявка не найдена.', 404);
      return json(publicOrder(order));
    }
    if (route === 'GET /api/review-context') {
      if (!uuid.test(requestId)) error('Ссылка на отзыв недействительна.', 404);
      const order = await sql(
        "SELECT snapshot FROM orders WHERE invite=? AND status='done'", requestId,
      ).first();
      if (!order) error('Ссылка на отзыв недействительна.', 404);
      const { city, side } = JSON.parse(order.snapshot);
      return json({ city, side });
    }
    if (route === 'GET /api/admin/list') {
      const [orders, reviews, cities, phases, pending] = await Promise.all([
        all('SELECT * FROM orders ORDER BY created DESC,id DESC LIMIT 200'),
        all('SELECT * FROM reviews ORDER BY created DESC,id DESC LIMIT 200'),
        all('SELECT * FROM locations ORDER BY city'),
        all('SELECT status,COUNT(*) AS count FROM orders GROUP BY status'),
        sql("SELECT COUNT(*) AS count FROM reviews WHERE state='pending'").first(),
      ]);
      return json({ orders, reviews, cities, counts: { ...Object.fromEntries(phases.map(row => [row.status, row.count])), reviews: pending.count } });
    }

    if (request.method !== 'POST') return json({ error: 'Страница не найдена.' }, 404);
    const body = await readJson(request);

    if (route === 'POST /api/order') {
      if (typeof body.key !== 'string' || !uuid.test(body.key)) error('Проверьте ключ заявки.');
      const existing = await sql('SELECT * FROM orders WHERE request_key=?', body.key).first();
      if (existing) return json(publicOrder(existing));

      const market = body.cash === 'USD' ? referenceRates : await exchangeRates();
      if (!cashCodes.includes(body.cash) || body.fx !== market.fx[body.cash] ||
          (body.cash !== 'USD' && body.date !== market.date)) {
        return json({ error: 'Курс обновился. Проверьте сумму и подтвердите расчёт ещё раз.', market }, 409);
      }
      const city = clean(body.city, 60);
      const locations = await all('SELECT city,active FROM locations');
      if (locations.some(place => !place.active && place.city.toLowerCase() === city.toLowerCase())) {
        error('Это направление сейчас приостановлено.');
      }
      let calculation;
      try {
        calculation = quote({ ...body, fx: market.fx[body.cash] });
      } catch (failure) {
        error(failure.message);
      }
      await restrictIntake(request, sql, 'order', 15);
      const snapshot = {
        ...calculation, side: body.side, cash: body.cash, city,
        network: networks.includes(body.network) ? body.network : '',
        date: body.cash === 'USD' ? '' : market.date,
        source: body.cash === 'USD' ? '' : market.source,
        fx: market.fx[body.cash],
      };
      const id = 'CA-' + crypto.randomUUID().replaceAll('-', '').slice(0, 14).toUpperCase();
      await sql('INSERT OR IGNORE INTO orders(id,request_key,snapshot) VALUES(?,?,?)',
        id, body.key, JSON.stringify(snapshot)).run();
      const saved = await sql('SELECT * FROM orders WHERE request_key=?', body.key).first();
      return json(publicOrder(saved), 201);
    }

    if (route === 'POST /api/review') {
      const name = clean(body.name, 60);
      const text = clean(body.body, 1000);
      if (!name || text.length < 8 || !Number.isInteger(body.stars) || body.stars < 1 || body.stars > 5) {
        error('Укажите имя, оценку и комментарий от 8 символов.');
      }
      let order;
      if (body.invite) {
        if (!uuid.test(body.invite)) error('Ссылка на отзыв недействительна.');
        order = await sql("SELECT id,snapshot FROM orders WHERE invite=? AND status='done'", body.invite).first();
        if (!order) error('Ссылка на отзыв недействительна.');
      }
      const snapshot = order ? JSON.parse(order.snapshot) : body;
      if (!['sell', 'buy'].includes(snapshot.side)) error('Выберите направление обмена.');
      await restrictIntake(request, sql, 'review', 5);
      const result = await sql(
        'INSERT OR IGNORE INTO reviews(id,order_id,name,city,side,stars,body,verified) VALUES(?,?,?,?,?,?,?,?)',
        crypto.randomUUID(), order?.id ?? null, name, clean(snapshot.city, 60), snapshot.side, body.stars, text, order ? 1 : 0,
      ).run();
      if (!result.meta.changes) error('Отзыв по этой заявке уже принят.', 409);
      return json({ ok: true }, 201);
    }

    if (route === 'POST /api/admin/order') {
      if (!orderId.test(body.id) || !['confirmed', 'done', 'cancelled'].includes(body.status)) {
        error('Проверьте заявку и статус.');
      }
      const offer = clean(body.offer, 1000);
      if (body.status === 'confirmed' && !offer) error('Введите согласованные условия.');
      const result = await sql(
        "UPDATE orders SET status=?,offer=?,publish=?,completed=CASE WHEN ?='done' THEN CURRENT_TIMESTAMP END,invite=CASE WHEN ?='done' THEN ? END WHERE id=? AND status IN ('new','confirmed')",
        body.status, offer, body.status === 'done' && body.publish === true ? 1 : 0,
        body.status, body.status, crypto.randomUUID(), body.id,
      ).run();
      if (!result.meta.changes) error('Заявка завершена, отменена или отсутствует.', 409);
      return json({ ok: true });
    }

    if (route === 'POST /api/admin/activity') {
      if (!orderId.test(body.id) || typeof body.publish !== 'boolean') error('Проверьте параметры публикации.');
      const result = await sql("UPDATE orders SET publish=? WHERE id=? AND status='done'",
        body.publish ? 1 : 0, body.id).run();
      if (!result.meta.changes) error('Завершённый обмен не найден.', 404);
      return json({ ok: true });
    }

    if (route === 'POST /api/admin/review') {
      if (!['pending', 'published', 'hidden'].includes(body.state) || !uuid.test(body.id)) {
        error('Проверьте отзыв и статус.');
      }
      const result = await sql('UPDATE reviews SET state=?,reply=? WHERE id=?',
        body.state, clean(body.reply, 1000), body.id).run();
      if (!result.meta.changes) error('Отзыв не найден.', 404);
      return json({ ok: true });
    }

    if (route === 'POST /api/admin/city') {
      const city = clean(body.city, 60);
      const coordinates = [body.lat, body.lon];
      const noCoordinates = coordinates.every(value => value === null);
      const hasCoordinates = coordinates.every(Number.isFinite) &&
        Math.abs(body.lat) <= 90 && Math.abs(body.lon) <= 180;
      if (!city || !cashCodes.includes(body.currency) || (!hasCoordinates && !noCoordinates)) {
        error('Проверьте название, валюту и координаты города.');
      }
      const additional = Array.isArray(body.currencies) ? cashCodes.filter(
        code => code !== body.currency && body.currencies.includes(code),
      ).join(',') : '';
      await sql(
        'INSERT INTO locations(city,country,aliases,currency,lat,lon,active,conditions,additional_currencies,meeting_options) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(city) DO UPDATE SET country=excluded.country,aliases=excluded.aliases,currency=excluded.currency,lat=excluded.lat,lon=excluded.lon,active=excluded.active,conditions=excluded.conditions,additional_currencies=excluded.additional_currencies,meeting_options=excluded.meeting_options',
        city, clean(body.country, 60), clean(body.aliases, 200), body.currency, body.lat, body.lon,
        body.active === true ? 1 : 0, clean(body.conditions, 300), additional, clean(body.meetingOptions, 160),
      ).run();
      return json({ ok: true });
    }

    return json({ error: 'Страница не найдена.' }, 404);
  } catch (failure) {
    if (!failure.status) console.error('CASHERS API:', failure.name, failure.message);
    return json({ error: failure.status ? failure.message : 'Сервис временно недоступен.' },
      failure.status || 503);
  }
}
