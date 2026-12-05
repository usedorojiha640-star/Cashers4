import { cashNames, defaultCities, referenceRates } from './config.mjs';
import { quote } from './math.mjs';
import { call, describe, directions, element, format, formatRate, link, statusLabels } from './client.mjs';

const $ = id => document.getElementById(id);
const compact = matchMedia('(max-width: 740px)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let side = 'sell';
let cash = 'USD';
let field = 'send';
let market = referenceRates;
let current = null;
let cities = defaultCities;
let cityName = '';
let globe;
let formsEnabled = null;
let reviews = [];
let reviewState = 'loading';
let reviewLimit = 3;
let activeInvite = '';
let orderContext = null;
let orderStatusKey = '';
let saved = [];
try {
  const stored = JSON.parse(sessionStorage.getItem('cashers.comparison.v2') || '[]');
  if (Array.isArray(stored)) saved = stored.slice(0, 2).filter(item => item?.quote && item.payload);
} catch {
  // Comparison works in memory if browser storage is unavailable.
}

function analytics(event) {
  (window.dataLayer ??= []).push({ event: 'cashers_' + event });
}

const steps = {
  sell: [
    ['Рассчитайте наличные', 'Выберите валюту и введите сумму USDT или желаемую сумму получения.'],
    ['Согласуйте условия', 'Укажите город и передайте менеджеру расчёт. Он подтвердит сумму и место встречи.'],
    ['Обменяйте USDT на наличные', 'Перед переводом проверьте реквизиты, сеть и порядок передачи с менеджером.'],
  ],
  buy: [
    ['Рассчитайте покупку', 'Введите сумму наличных или сколько USDT хотите получить.'],
    ['Уточните курс и сеть', 'Согласуйте сумму, адрес кошелька и место встречи с менеджером.'],
    ['Получите USDT', 'Проверьте реквизиты, сумму и поступление в согласованной сети.'],
  ],
};

function renderSteps() {
  $('stepsTitle').textContent = side === 'sell' ? 'Как проходит продажа' : 'Как проходит покупка';
  $('stepsIntro').textContent = side === 'sell' ? 'От USDT до наличных.' : 'От наличных до USDT.';
  $('steps').replaceChildren(...steps[side].map(([title, text]) => {
    const row = element('li');
    const copy = element('div');
    copy.append(element('strong', title), element('p', text));
    row.append(copy);
    return row;
  }));
}

function calculate(animate = false) {
  const opposite = field === 'send' ? 'receive' : 'send';
  const selling = side === 'sell';
  $('from').textContent = selling ? 'USDT' : cash;
  $('to').textContent = selling ? cash : 'USDT';
  $('sendField').dataset.source = String(field === 'send');
  $('receiveField').dataset.source = String(field === 'receive');
  document.querySelectorAll('[data-side]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.side === side)));
  document.querySelectorAll('[data-cash]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.cash === cash)));
  $('adjustLabel').textContent = selling ? 'Надбавка +2,5%' : 'Удержание −3%';

  try {
    current = quote({ side, cash, field, value: $(field).value, fx: market.fx[cash] });
    $(opposite).value = format(opposite === 'send' ? current.sent : current.received);
    $(field).setAttribute('aria-invalid', 'false');
    $(opposite).setAttribute('aria-invalid', 'false');
    const adjustment = (current.adjustment > 0 ? '+' : '') + format(current.adjustment) + ' ' + current.to;
    $('spread').textContent = adjustment;
    $('baseRate').textContent = '1 USDT ≈ ' + formatRate(market.fx[cash]) + ' ' + cash;
    $('base').textContent = format(current.base) + ' ' + current.to;
    $('adjust').textContent = adjustment;
    $('result').textContent = format(current.received) + ' ' + current.to;

    const references = cash === 'USD' ? 'База 1 USDT = 1 USD'
      : market.source + ' · ' + market.date.split('-').reverse().join('.');
    const target = current.target !== null && current.received > current.target
      ? 'После округления вы получите ' + format(current.received) + ' ' + current.to + '. ' : '';
    $('note').textContent = target + references + ' · Итог подтвердит менеджер.';
    $('note').dataset.error = 'false';
    if (animate && !reduceMotion.matches) {
      $(opposite).animate?.([{ opacity: .35, transform: 'translateY(3px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 240 });
    }
  } catch (failure) {
    current = null;
    $(opposite).value = '';
    $(field).setAttribute('aria-invalid', 'true');
    $(opposite).setAttribute('aria-invalid', 'false');
    for (const id of ['spread', 'baseRate', 'base', 'adjust', 'result']) $(id).textContent = '—';
    $('note').textContent = failure.message;
    $('note').dataset.error = 'true';
  }

  $('save').disabled = !current;
  $('closingTotal').textContent = current ? describe(current) : '';
  $('mobileTotal').textContent = current ? describe(current) + ' · Обсудить' : 'Калькулятор обмена ↑';
  $('saveMsg').hidden = true;
}

function changeDirection(value) {
  if (value === side) return;
  side = value;
  calculate(true);
  renderSteps();
  analytics('direction_selected');
}

for (const id of ['send', 'receive']) {
  $(id).addEventListener('input', () => { field = id; calculate(); });
  $(id).addEventListener('change', () => {
    if (current) analytics('calculation');
  });
}
document.querySelectorAll('[data-side]').forEach(button => {
  button.onclick = () => changeDirection(button.dataset.side);
});
$('swap').onclick = () => changeDirection(side === 'sell' ? 'buy' : 'sell');
document.querySelectorAll('[data-cash]').forEach(button => {
  button.onclick = () => {
    cash = button.dataset.cash;
    calculate(true);
    analytics('currency_selected');
  };
});
document.querySelectorAll('[data-value]').forEach(button => {
  button.onclick = () => { $(field).value = button.dataset.value; calculate(true); };
});

function useExample([newSide, newCash, newField, value]) {
  side = newSide;
  cash = newCash;
  field = newField;
  $(field).value = value;
  calculate(true);
  renderSteps();
  location.hash = 'calc';
}

document.querySelectorAll('[data-example]').forEach(button => {
  button.onclick = () => useExample(button.dataset.example.split(','));
});

function cityMatches(place, input) {
  return [place.city, place.country, place.aliases].some(value => value.toLocaleLowerCase().includes(input));
}

function matchingCity(value) {
  return cities.find(place => place.city.toLocaleLowerCase() === value);
}

function renderCityButtons() {
  const query = $('city').value.trim().toLocaleLowerCase();
  const matches = cities.filter(city => cityMatches(city, query)).slice(0, 8);
  $('cityList').replaceChildren(...matches.map(place => {
    const button = element('button', place.city);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(place.city === cityName));
    if (!place.active) button.title = 'Направление приостановлено';
    button.onclick = () => selectCity(place.city);
    return button;
  }));
}

function selectCity(value, known = true) {
  const input = value.trim().slice(0, 60);
  const city = known ? matchingCity(input.toLocaleLowerCase()) : null;
  cityName = city?.city || input;
  $('city').value = cityName;
  $('cityCard').hidden = !cityName;
  $('placeName').textContent = cityName + (city?.country ? ' · ' + city.country : '');
  $('selectedCity').textContent = cityName ? cityName + ' · изменить город ↓' : 'Указать город встречи ↓';

  if (city && !city.active) $('placeHint').textContent = 'Направление временно приостановлено.';
  else if (city) {
    cash = city.currency;
    $('placeHint').textContent = [cashNames[cash], city.meeting_options,
      city.conditions || 'Место встречи подтвердит менеджер.'].filter(Boolean).join(' · ');
  } else $('placeHint').textContent = 'Доступность обмена уточнит менеджер.';

  const extraCurrencies = city?.active ? city.additional_currencies?.split(',').filter(Boolean) || [] : [];
  $('cityCurrencies').hidden = !extraCurrencies.length;
  $('cityCurrencies').replaceChildren(...(extraCurrencies.length ? [city.currency, ...extraCurrencies] : []).map(code => {
    const button = element('button', code);
    button.onclick = () => { cash = code; calculate(true); };
    return button;
  }));
  globe?.select(city?.city || '');
  renderCityButtons();
  calculate(true);
  if (cityName) analytics('city_selected');
}

$('city').oninput = renderCityButtons;
$('cityForm').onsubmit = event => {
  event.preventDefault();
  const input = $('city').value.trim();
  const query = input.toLocaleLowerCase();
  const match = matchingCity(query) || cities.find(place =>
    place.aliases.split(',').some(alias => alias.trim().toLocaleLowerCase() === query && query));
  selectCity(match?.city ?? input);
};

let loadingGlobe = false;
async function showGlobe(show) {
  $('mapVisual').hidden = !show;
  $('revealMap').textContent = show ? 'Свернуть глобус' : 'Показать глобус';
  $('revealMap').setAttribute('aria-expanded', String(show));
  if (!show || globe || loadingGlobe) return;
  loadingGlobe = true;
  try {
    const { makeGlobe } = await import('./globe.js');
    globe = makeGlobe($('earth'), Object.fromEntries(
      ['motion', 'zoomIn', 'zoomOut', 'resetMap'].map(id => [id === 'resetMap' ? 'reset' : id, $(id)]),
    ), selectCity);
    globe.setCities(cities);
    if (cityName) globe.select(cityName);
  } catch {
    $('mapVisual').hidden = true;
    $('revealMap').hidden = true;
  } finally {
    loadingGlobe = false;
  }
}

$('revealMap').onclick = () => showGlobe($('mapVisual').hidden);
compact.addEventListener('change', () => showGlobe(!compact.matches));

function payload() {
  return {
    side, cash, field,
    value: $(field).value,
    fx: market.fx[cash],
    date: cash === 'USD' ? '' : market.date,
  };
}

function persistComparison() {
  try { sessionStorage.setItem('cashers.comparison.v2', JSON.stringify(saved)); } catch {}
}

function displayComparison() {
  $('comparison').hidden = saved.length === 0;
  $('saved').replaceChildren(...saved.map(item => {
    const card = element('article', '', 'compare-item');
    const apply = element('button', 'Открыть в калькуляторе', 'button outline');
    apply.onclick = () => {
      if (item.city) selectCity(item.city);
      useExample([item.payload.side, item.payload.cash, item.payload.field, item.payload.value]);
    };
    card.append(element('h3', describe(item.quote)),
      element('small', [item.city, directions[item.payload.side], item.payload.date || 'База USD', item.time].filter(Boolean).join(' · ')),
      element('p', 'Отдаёте по базовому курсу ≈ ' + format(item.quote.usd) + ' USD'),
      element('p', 'Поправка ' + (item.quote.adjustment > 0 ? '+' : '') + format(item.quote.adjustment) + ' ' + item.quote.to),
      apply);
    return card;
  }));
}

$('save').onclick = () => {
  if (!current) return;
  const item = { quote: current, payload: payload(), city: cityName, time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) };
  const duplicate = saved.some(entry => JSON.stringify(entry.payload) === JSON.stringify(item.payload) && entry.city === item.city);
  if (!duplicate) {
    saved = [...saved, item].slice(-2);
    persistComparison();
    displayComparison();
  }
  $('saveMsg').hidden = false;
  $('saveMsg').replaceChildren(document.createTextNode(duplicate ? 'Расчёт уже сохранён. ' : 'Расчёт сохранён. '));
  const anchor = element('a', 'Посмотреть ↓');
  anchor.href = '#comparison';
  $('saveMsg').append(anchor);
};
$('clear').onclick = () => { saved = []; persistComparison(); displayComparison(); $('saveMsg').hidden = true; };

for (const button of document.querySelectorAll('.dismiss')) button.onclick = () => button.closest('dialog').close();
function showDialog(id) {
  document.querySelectorAll('dialog[open]').forEach(dialog => { if (dialog.id !== id) dialog.close(); });
  if (!$(id).open) $(id).showModal();
}

function messageForOrder() {
  const parts = ['Здравствуйте! Хочу обсудить обмен CASHERS.'];
  if (orderContext?.id) parts.push('Заявка ' + orderContext.id);
  if (orderContext?.quote) parts.push('Расчёт: ' + describe(orderContext.quote));
  else parts.push(directions[side] + ' · ' + cash);
  const city = $('orderCity').value.trim();
  const network = $('network').value;
  if (city) parts.push('Город: ' + city);
  if (network) parts.push('Сеть: ' + network);
  parts.push('Подскажите итоговый курс и условия встречи.');
  $('message').value = parts.join('\n');
}

function orderControls() {
  $('create').disabled = !orderContext?.quote || formsEnabled !== true || Boolean(orderContext?.id);
  $('statusLink').hidden = !orderContext?.id;
  if (orderContext?.id) $('statusLink').href = link('order', orderContext.key);
  messageForOrder();
}

function openOrder() {
  orderContext = { quote: current, payload: payload() };
  $('orderCity').value = cityName;
  $('summary').textContent = current ? describe(current) : 'Сумму и курс можно уточнить в Telegram.';
  $('orderMessage').textContent = formsEnabled === false
    ? 'Скопируйте сообщение для менеджера и вставьте его в Telegram.' : '';
  orderControls();
  showDialog('orderDialog');
  analytics('quote_opened');
}

$('request').onclick = openOrder;
$('lastRequest').onclick = openOrder;
$('mobileTotal').onclick = () => { if (current) openOrder(); else location.hash = 'calc'; };
$('orderCity').oninput = () => { orderContext.id = ''; $('orderMessage').textContent = ''; orderControls(); };
$('network').onchange = $('orderCity').oninput;
$('statusLink').onclick = () => $('orderDialog').close();

function requestKeyFor(fields) {
  const signature = JSON.stringify(fields);
  try {
    const prior = JSON.parse(sessionStorage.getItem('cashers.request.v2') || 'null');
    if (prior?.signature === signature) return prior.key;
  } catch {}
  if (orderContext.signature === signature) return orderContext.key;
  const key = crypto.randomUUID();
  try { sessionStorage.setItem('cashers.request.v2', JSON.stringify({ signature, key })); } catch {}
  orderContext.signature = signature;
  return key;
}

$('create').onclick = async () => {
  const context = orderContext;
  const rawCity = $('orderCity').value.trim();
  const city = matchingCity(rawCity.toLocaleLowerCase())?.city || rawCity;
  const fields = { ...context.payload, city, network: $('network').value };
  context.key = requestKeyFor(fields);
  $('create').disabled = true;
  $('orderCity').disabled = $('network').disabled = true;
  $('orderMessage').textContent = 'Создаём заявку…';
  try {
    const order = await call('order', { ...fields, key: context.key });
    if (context !== orderContext) return;
    context.id = order.id;
    context.quote = order.snapshot;
    $('summary').textContent = describe(order.snapshot);
    $('orderMessage').textContent = 'Заявка ' + order.id + ' сохранена. Отправьте её номер менеджеру в Telegram.';
    analytics('request_created');
  } catch (failure) {
    if (context !== orderContext) return;
    $('orderMessage').textContent = failure.message;
    if (failure.market) {
      market = failure.market;
      calculate(true);
      context.payload = payload();
      context.quote = current;
      $('summary').textContent = current ? describe(current) : 'Проверьте сумму в калькуляторе.';
    }
  } finally {
    $('orderCity').disabled = $('network').disabled = false;
    orderControls();
  }
};

$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('message').value);
    $('orderMessage').textContent = 'Текст скопирован. Вставьте его в Telegram.';
    analytics('request_copied');
  } catch {
    $('message').focus();
    $('message').select();
    $('orderMessage').textContent = 'Скопируйте выделенный текст.';
  }
};
document.querySelectorAll('.telegram').forEach(anchor => {
  anchor.addEventListener('click', () => analytics('telegram_click'));
});

async function fetchStatus(key) {
  orderStatusKey = key;
  $('statusMessage').textContent = 'Загружаем заявку…';
  $('statusQuote').hidden = true;
  $('statusOffer').textContent = '';
  $('statusReview').hidden = true;
  showDialog('statusDialog');
  try {
    const order = await call('order?key=' + encodeURIComponent(key));
    if (key !== orderStatusKey) return;
    $('statusMessage').textContent = order.id + ' · ' + statusLabels[order.status];
    $('statusQuote').hidden = false;
    $('statusQuote').textContent = describe(order.snapshot) + (order.snapshot.city ? ' · ' + order.snapshot.city : '');
    $('statusOffer').textContent = order.offer || (order.status === 'new'
      ? 'Условия появятся здесь после согласования с менеджером.' : '');
    if (order.invite) {
      $('statusReview').hidden = false;
      $('statusReview').href = link('review', order.invite);
    }
  } catch (failure) {
    $('statusMessage').textContent = failure.message;
  }
}
$('statusRefresh').onclick = () => fetchStatus(orderStatusKey);

function reviewFilters() {
  reviewLimit = 3;
  renderReviews();
}

function renderReviews() {
  const search = $('reviewCity').value.trim().toLocaleLowerCase();
  const filter = $('reviewSide').value;
  const items = reviews.filter(review => (!filter || review.side === filter) &&
    review.city.toLocaleLowerCase().includes(search));
  if ($('sort').value === 'old') items.reverse();

  $('reviewFilters').hidden = !reviews.length;
  $('more').hidden = items.length <= reviewLimit;
  if (reviewState === 'error') $('reviewStats').textContent = 'Отзывы временно недоступны.';
  else if (items.length) $('reviewStats').textContent = format(items.reduce((sum, item) => sum + item.stars, 0) / items.length) +
    ' из 5 · Отзывов: ' + items.length;
  else if (reviewState === 'ready') {
    $('reviewStats').textContent = reviews.length ? 'По этому запросу отзывов пока нет.'
      : 'Здесь появятся комментарии клиентов после модерации.';
  }
  $('reviewList').replaceChildren(...items.slice(0, reviewLimit).map(review => {
    const card = element('article', '', 'review');
    const stars = element('p', '★'.repeat(review.stars), 'stars');
    stars.setAttribute('aria-label', 'Оценка ' + review.stars + ' из 5');
    const date = review.created.slice(0, 10).split('-').reverse().join('.');
    card.append(element('h3', review.name), stars,
      element('small', [review.city, directions[review.side], date].filter(Boolean).join(' · ')));
    if (review.verified) card.append(element('p', 'Обмен подтверждён', 'verified'));
    if (review.body.length > 300) {
      card.append(element('p', review.body.slice(0, 265).trimEnd() + '…', 'body'));
      const expanded = element('details');
      expanded.append(element('summary', 'Читать полностью'), element('p', review.body, 'body'));
      card.append(expanded);
    } else card.append(element('p', review.body, 'body'));
    if (review.reply) card.append(element('blockquote', 'Ответ CASHERS: ' + review.reply));
    return card;
  }));
}

for (const id of ['reviewCity', 'reviewSide', 'sort']) $(id).addEventListener('input', reviewFilters);
$('reviewReset').onclick = () => { $('reviewCity').value = $('reviewSide').value = ''; $('sort').value = 'new'; reviewFilters(); };
$('more').onclick = () => { reviewLimit += 9; renderReviews(); };
$('cityReviews').onclick = () => { $('reviewCity').value = cityName; $('reviewSide').value = side; reviewFilters(); };

async function openReview(invite) {
  const form = $('reviewForm');
  form.reset();
  form.querySelector('button').disabled = formsEnabled === false || Boolean(invite);
  activeInvite = invite || '';
  form.elements.city.readOnly = false;
  form.elements.side.disabled = false;
  form.elements.city.value = cityName;
  form.elements.side.value = side;
  $('reviewMessage').textContent = formsEnabled === false ? 'Форма отзывов временно недоступна.' : '';
  showDialog('reviewDialog');

  if (!invite) return;
  $('reviewMessage').textContent = 'Проверяем ссылку на отзыв…';
  try {
    const review = await call('review-context?key=' + encodeURIComponent(invite));
    if (activeInvite !== invite) return;
    form.elements.city.value = review.city;
    form.elements.side.value = review.side;
    form.elements.city.readOnly = true;
    form.elements.side.disabled = true;
    form.querySelector('button').disabled = false;
    $('reviewMessage').textContent = 'Отзыв будет привязан к завершённому обмену.';
  } catch (failure) {
    $('reviewMessage').textContent = failure.message;
  }
}

$('reviewOpen').onclick = () => openReview();
$('reviewForm').onsubmit = async event => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector('button');
  const data = Object.fromEntries(new FormData(form));
  data.stars = Number(data.stars);
  data.invite = activeInvite;
  button.disabled = true;
  try {
    await call('review', data);
    $('reviewMessage').textContent = 'Спасибо! Комментарий отправлен на модерацию.';
    form.elements.body.value = '';
    analytics('review_submitted');
  } catch (failure) {
    $('reviewMessage').textContent = failure.message;
    button.disabled = false;
  }
};

function renderActivity({ entries, stats }) {
  $('activity').hidden = !entries.length;
  if (!entries.length) return;
  $('activityStats').textContent = stats ? stats.count + ' опубликованных обменов за ' + stats.days + ' дней' : '';
  function filterFeed() {
    const filterSide = $('activitySide').value;
    const filterCash = $('activityCash').value;
    const filtered = entries.filter(row => (!filterSide || row.side === filterSide) && (!filterCash || row.cash === filterCash));
    $('feed').replaceChildren(...filtered.slice(0, 8).map(row => {
      const caption = [row.day.split('-').reverse().join('.'), directions[row.side], row.cash, row.band + ' USD в эквиваленте'].join(' · ');
      const button = element('button', caption + ' ↗');
      button.title = 'Открыть пример похожего обмена';
      button.onclick = () => {
        const sample = row.band === 'до 1 000' ? 500 : row.band === '1 000–10 000' ? 5000 : 10_000;
        const value = row.side === 'sell' ? sample : Math.round(sample * market.fx[row.cash]);
        useExample([row.side, row.cash, 'send', String(value)]);
      };
      return button;
    }));
    if (!filtered.length) $('feed').append(element('p', 'В этом направлении пока нет записей.'));
  }
  $('activitySide').onchange = $('activityCash').onchange = filterFeed;
  filterFeed();
}

function route() {
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.has('order')) fetchStatus(hash.get('order'));
  else if (hash.has('review')) openReview(hash.get('review'));
}
window.addEventListener('hashchange', route);
for (const id of ['reviewDialog', 'statusDialog']) {
  $(id).addEventListener('close', () => {
    if (location.hash.startsWith(id === 'reviewDialog' ? '#review=' : '#order=')) {
      history.replaceState(null, '', location.pathname + location.search + (id === 'reviewDialog' ? '#reviews' : '#calc'));
    }
  });
}

calculate();
renderSteps();
renderCityButtons();
displayComparison();
showGlobe(!compact.matches);
route();
new IntersectionObserver(([entry]) => { $('mobileTotal').hidden = entry.isIntersecting; }).observe($('calc'));

async function refreshRates() {
  try {
    const rates = await call('rates');
    if (rates.fx && rates.date) { market = rates; calculate(); }
  } catch {
    // The local reference snapshot is usable even with no exchange-rate response.
  }
}
refreshRates();
setInterval(() => { if (!document.hidden) refreshRates(); }, 600_000);
call('status').then(result => {
  formsEnabled = result.forms;
  if ($('orderDialog').open) orderControls();
}).catch(() => { formsEnabled = false; });
call('cities').then(data => {
  cities = data;
  renderCityButtons();
  globe?.setCities(cities);
  if (cityName) globe?.select(cityName);
}).catch(() => {});
call('reviews').then(data => {
  reviews = data;
  reviewState = 'ready';
  renderReviews();
}).catch(() => { reviewState = 'error'; renderReviews(); });
function refreshActivity() { call('activity').then(renderActivity).catch(() => {}); }
refreshActivity();
setInterval(() => { if (!document.hidden) refreshActivity(); }, 120_000);
