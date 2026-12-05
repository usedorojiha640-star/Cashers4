import { cashCodes, referenceRates } from '../src/config.mjs';

const endpoint = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=PLN,EUR,CNY';
let cached = referenceRates;
let fetchedAt = 0;
let pending;

export async function exchangeRates() {
  if (Date.now() - fetchedAt < (cached.fallback ? 60_000 : 3_600_000)) return cached;
  if (!pending) pending = refreshRates().finally(() => { pending = undefined; });
  return pending;
}

async function refreshRates() {
  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return cached;
    const data = await response.json();
    if (data.base !== 'USD' || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) ||
        data.date < cached.date || !cashCodes.slice(1).every(code =>
          Number.isFinite(data.rates?.[code]) && data.rates[code] > 0)) return cached;
    cached = { fx: { ...data.rates, USD: 1 }, date: data.date, source: 'Frankfurter', fallback: false };
    return cached;
  } catch {
    return cached;
  } finally {
    fetchedAt = Date.now();
  }
}
