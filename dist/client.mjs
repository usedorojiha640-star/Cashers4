export const directions = { sell: 'Продажа USDT', buy: 'Покупка USDT' };
export const statusLabels = {
  new: 'На согласовании',
  confirmed: 'Условия согласованы',
  done: 'Обмен завершён',
  cancelled: 'Заявка отменена',
};
const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const rate = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 6 });
export const format = value => money.format(value);
export const formatRate = value => rate.format(value);
export const describe = ({ sent, from, received, to }) => format(sent) + ' ' + from + ' → ' + format(received) + ' ' + to;

export function element(tag, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

export async function call(path, data, secret) {
  const headers = {};
  if (data) headers['Content-Type'] = 'application/json';
  if (secret) headers.Authorization = 'Bearer ' + secret;
  const response = await fetch('/api/' + path, {
    method: data ? 'POST' : 'GET',
    headers,
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(12_000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(Error(result.error || 'Сервис временно недоступен.'), result, { status: response.status });
  return result;
}

export function link(kind, key) {
  return location.origin + '/#' + kind + '=' + encodeURIComponent(key);
}
