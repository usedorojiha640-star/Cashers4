export const cashNames = {
  USD: 'Доллар США',
  PLN: 'Польский злотый',
  EUR: 'Евро',
  CNY: 'Китайский юань',
};
export const cashCodes = Object.keys(cashNames);
export const networks = ['TRC-20', 'ERC-20', 'BEP-20', 'Polygon'];

// Reference figures from the ECB for 2026-12-04, converted from EUR to USD.
export const referenceRates = {
  date: '2026-12-04',
  source: 'ЕЦБ',
  fx: { USD: 1, PLN: 4.449 / 1.0801, EUR: 1 / 1.0801, CNY: 7.2049 / 1.0801 },
  fallback: true,
};

export const defaultCities = [
  { city: 'Варшава', country: 'Польша', aliases: 'Warszawa, Warsaw', currency: 'PLN', lon: 21.01, lat: 52.23 },
  { city: 'Берлин', country: 'Германия', aliases: 'Berlin', currency: 'EUR', lon: 13.40, lat: 52.52 },
  { city: 'Шанхай', country: 'Китай', aliases: 'Shanghai, 上海', currency: 'CNY', lon: 121.47, lat: 31.23 },
  { city: 'Нью-Йорк', country: 'США', aliases: 'New York, NYC', currency: 'USD', lon: -74.00, lat: 40.71 },
].map(place => ({ ...place, active: 1, conditions: '', additional_currencies: '', meeting_options: '' }));
