import { cashCodes, cashNames } from './config.mjs';
import { call, describe, directions, element, link, statusLabels } from './client.mjs';

const $ = id => document.getElementById(id);
let key = '';
let data;
let tab = 'orders';

function formField(parent, label, value, options = {}) {
  const wrapper = element('label', label);
  const control = element(options.tag || 'input');
  if (options.tag === 'select') {
    for (const [code, name] of options.items) {
      const option = element('option', name);
      option.value = code;
      control.append(option);
    }
  } else if (options.tag === 'textarea') control.rows = 3;
  else if (options.type) control.type = options.type;
  if (options.type === 'checkbox') {
    wrapper.className = 'check';
    control.checked = Boolean(value);
    wrapper.prepend(control);
  } else {
    control.value = value ?? '';
    wrapper.append(control);
  }
  if (options.readOnly) control.readOnly = true;
  parent.append(wrapper);
  return control;
}

function record(title, body) {
  const card = element('article', '', 'record');
  card.append(element('h3', title), element('p', body));
  return card;
}

function action(parent, title, route, payload, primary = false) {
  const button = element('button', title, 'button ' + (primary ? 'primary' : 'subtle'));
  button.onclick = async () => {
    const buttons = parent.querySelectorAll('button');
    buttons.forEach(control => { control.disabled = true; });
    try {
      await call('admin/' + route, payload(), key);
      await load('Изменения сохранены.');
    } catch (failure) {
      $('panelNotice').textContent = failure.message;
    } finally {
      buttons.forEach(control => { control.disabled = false; });
    }
  };
  parent.append(button);
}

function showOrder(order) {
  const quote = JSON.parse(order.snapshot);
  const card = record(order.id + ' · ' + statusLabels[order.status],
    [describe(quote), quote.city, quote.network, order.created].filter(Boolean).join(' · '));
  const links = element('div', '', 'links');
  const status = element('a', 'Ссылка для клиента на условия');
  status.href = link('order', order.request_key);
  links.append(status);
  if (order.invite) {
    const invite = element('a', 'Ссылка для клиента на подтверждённый отзыв');
    invite.href = link('review', order.invite);
    links.append(invite);
  }

  if (['new', 'confirmed'].includes(order.status)) {
    const offer = formField(card, 'Согласованные курс, сумма и условия встречи', order.offer, { tag: 'textarea' });
    offer.maxLength = 1000;
    const publish = formField(card, 'Разрешить публикацию обезличенного обмена в ленте после завершения', false, { type: 'checkbox' });
    const buttons = element('div', '', 'record-actions');
    const orderPayload = status => ({ id: order.id, status, offer: offer.value, publish: publish.checked });
    action(buttons, 'Согласовать условия', 'order', () => orderPayload('confirmed'), true);
    action(buttons, 'Завершить обмен', 'order', () => orderPayload('done'));
    action(buttons, 'Отменить заявку', 'order', () => orderPayload('cancelled'));
    card.append(buttons);
  } else {
    if (order.offer) card.append(element('p', order.offer));
    if (order.status === 'done') {
      const buttons = element('div', '', 'record-actions');
      action(buttons, order.publish ? 'Исключить из публичной ленты' : 'Разрешить показ в ленте',
        'activity', () => ({ id: order.id, publish: !order.publish }));
      card.append(buttons);
    }
  }
  card.append(links);
  return card;
}

function showReview(review) {
  const state = { pending: 'На модерации', published: 'Опубликован', hidden: 'Скрыт' }[review.state];
  const card = record(review.name + ' · ' + review.stars + '/5 · ' + state, review.body);
  card.append(element('small', [review.city, directions[review.side], review.created, review.verified ? 'Обмен подтверждён' : 'Обычный отзыв'].filter(Boolean).join(' · ')));
  const reply = formField(card, 'Ответ представителя CASHERS', review.reply, { tag: 'textarea' });
  reply.maxLength = 1000;
  const buttons = element('div', '', 'record-actions');
  action(buttons, 'Опубликовать и сохранить ответ', 'review', () => ({ id: review.id, state: 'published', reply: reply.value }), true);
  action(buttons, 'Скрыть отзыв', 'review', () => ({ id: review.id, state: 'hidden', reply: reply.value }));
  card.append(buttons);
  return card;
}

function numberOrNull(field) {
  return field.value.trim() ? Number(field.value.trim().replace(',', '.')) : null;
}

function showCity(place) {
  const card = record(place.city || 'Добавить город', place.city && (place.active ? 'Доступен для запроса' : 'Приостановлен'));
  const fields = element('div', '', 'form-grid');
  const city = formField(fields, 'Название города', place.city, { readOnly: Boolean(place.city) });
  const country = formField(fields, 'Страна', place.country);
  const aliases = formField(fields, 'Другие названия через запятую', place.aliases);
  const currency = formField(fields, 'Валюта расчёта', place.currency, {
    tag: 'select', items: cashCodes.map(code => [code, code + ' · ' + cashNames[code]]),
  });
  const latitude = formField(fields, 'Широта', place.lat);
  const longitude = formField(fields, 'Долгота', place.lon);
  card.append(fields);
  const meetingOptions = formField(card, 'Форматы встречи', place.meeting_options);
  meetingOptions.maxLength = 160;
  const additional = element('div', '', 'operator-tabs');
  additional.append(element('span', 'Дополнительные валюты'));
  const currencies = cashCodes.map(code => [code,
    formField(additional, code, place.additional_currencies?.split(',').includes(code), { type: 'checkbox' }),
  ]);
  card.append(additional);
  const conditions = formField(card, 'Условия встречи', place.conditions, { tag: 'textarea' });
  const active = formField(card, 'Город доступен для запроса', place.active, { type: 'checkbox' });
  const buttons = element('div', '', 'record-actions');
  action(buttons, 'Сохранить город', 'city', () => ({
    city: city.value,
    country: country.value,
    aliases: aliases.value,
    currency: currency.value,
    currencies: currencies.filter(([, input]) => input.checked).map(([code]) => code),
    meetingOptions: meetingOptions.value,
    lat: numberOrNull(latitude),
    lon: numberOrNull(longitude),
    conditions: conditions.value,
    active: active.checked,
  }), true);
  card.append(buttons);
  return card;
}

function render() {
  $('searchBox').hidden = tab !== 'orders';
  document.querySelectorAll('[data-tab]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.tab === tab));
  });
  if (!data) return;
  $('counts').replaceChildren(...[['new', 'На согласовании'], ['confirmed', 'Согласованы'], ['done', 'Завершены'], ['reviews', 'Отзывы к проверке']].map(([key, title]) => {
    const tile = element('div');
    tile.append(element('strong', data.counts[key] || 0), element('span', title));
    return tile;
  }));
  let records;
  if (tab === 'orders') {
    const query = $('search').value.trim().toLocaleLowerCase();
    records = data.orders.filter(order => [order.id, JSON.parse(order.snapshot).city].some(
      value => value.toLocaleLowerCase().includes(query),
    )).map(showOrder);
  } else if (tab === 'reviews') records = data.reviews.map(showReview);
  else records = [...data.cities, { city: '', currency: 'USD', active: true }].map(showCity);
  $('lists').replaceChildren(...(records.length ? records : [element('p', 'Записей пока нет.')]));
}

async function load(message = 'Данные обновлены.') {
  const activeKey = key;
  try {
    const result = await call('admin/list', undefined, activeKey);
    if (key !== activeKey) return;
    data = result;
    $('loginForm').hidden = true;
    $('operator').hidden = false;
    $('panelNotice').textContent = message;
    render();
  } catch (failure) {
    $('panelNotice').textContent = failure.message;
    if (failure.status === 401) logout(false);
  }
}

function logout(clearMessage = true) {
  key = '';
  data = null;
  $('key').value = '';
  $('lists').replaceChildren();
  $('operator').hidden = true;
  $('loginForm').hidden = false;
  if (clearMessage) $('panelNotice').textContent = '';
}

$('loginForm').onsubmit = async event => {
  event.preventDefault();
  key = $('key').value.trim();
  $('key').value = '';
  await load('Кабинет открыт.');
};
$('reload').onclick = () => load();
$('logout').onclick = () => logout();
$('search').oninput = render;
document.querySelectorAll('[data-tab]').forEach(button => {
  button.onclick = () => { tab = button.dataset.tab; render(); };
});
