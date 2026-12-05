import { cashCodes } from './config.mjs';

const MAX_CENTS = 99_999_999_999_999n;
const FX_SCALE = 1_000_000n;
const roundDiv = (value, divisor) => (value + divisor / 2n) / divisor;

export function quote({ side, cash, field, value, fx }) {
  if (!cashCodes.includes(cash) || !['sell', 'buy'].includes(side) ||
      !['send', 'receive'].includes(field)) {
    throw Error('Проверьте направление и валюту.');
  }

  const raw = String(value).trim().replace(/[\s\u2009\u202f]/g, '').replace(',', '.');
  if (!/^(?:\d{1,12}(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw)) {
    throw Error('Введите сумму с точностью до двух знаков после запятой.');
  }
  const [whole, fraction = ''] = raw.split('.');
  const input = BigInt((whole || '0') + fraction.padEnd(2, '0'));
  if (!input) throw Error('Сумма должна быть больше нуля.');

  if (!Number.isFinite(fx) || fx < 0.000001 || fx > 10_000) {
    throw Error('Курс пока недоступен. Уточните у менеджера.');
  }
  const units = BigInt(Math.round(fx * Number(FX_SCALE)));
  const selling = side === 'sell';
  const baseNumerator = selling ? units : FX_SCALE;
  const baseDenominator = selling ? FX_SCALE : units;
  const numerator = baseNumerator * (selling ? 1025n : 970n);
  const denominator = baseDenominator * 1000n;

  // Round the cost upward for a target payout so the estimate covers the target.
  const sent = field === 'send' ? input : (input * denominator + numerator - 1n) / numerator;
  const received = roundDiv(sent * numerator, denominator);
  if (!received) throw Error('Для этой валюты нужна сумма больше.');
  if (sent > MAX_CENTS || received > MAX_CENTS) throw Error('Сумма слишком велика для калькулятора.');

  const base = roundDiv(sent * baseNumerator, baseDenominator);
  return {
    sent: Number(sent) / 100,
    received: Number(received) / 100,
    base: Number(base) / 100,
    adjustment: Number(received - base) / 100,
    target: field === 'receive' ? Number(input) / 100 : null,
    rate: Number(numerator) / Number(denominator),
    from: selling ? 'USDT' : cash,
    to: selling ? cash : 'USDT',
    usd: Number(sent) / (selling ? 100 : fx * 100),
  };
}
