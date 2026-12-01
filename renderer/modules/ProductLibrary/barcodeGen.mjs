/**
 * 0.1.129: pure barcode-number generation for the product editor's Barcode
 * builder. Values only — no rendering (bwip-js draws the picture). Kept out of
 * the component so the maths runs under plain `npm test` (menuIntent.mjs
 * pattern): EAN-13 / UPC-A with a valid check digit, Code 128 free-form, and a
 * helper that regenerates until the value is unused by any product.
 */

export const BARCODE_FORMATS = [
  { value: 'ean13', label: 'EAN-13' },
  { value: 'upca', label: 'UPC-A' },
  { value: 'code128', label: 'Code 128' },
];

/** GS1 country prefixes. `range` lets one entry cover a block (Italy 80–83). */
export const GS1_PREFIXES = [
  { value: '884', label: 'Cambodia (884)' },
  { value: '885', label: 'Thailand (885)' },
  { value: '80', range: ['80', '81', '82', '83'], label: 'Italy (80–83)' },
  { value: '93', label: 'Australia (93)' },
  { value: '00', label: 'United States (000–019)' },
];

function cleanDigits(s) {
  return String(s ?? '').replace(/\D/g, '');
}

function randomDigits(n, rand) {
  let out = '';
  for (let i = 0; i < n; i += 1) out += Math.floor(rand() * 10);
  return out;
}

/** EAN-13 check digit for the first 12 digits. */
export function ean13CheckDigit(data12) {
  const d = cleanDigits(data12);
  if (d.length !== 12) throw new Error('EAN-13 needs 12 data digits');
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(d[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

/** UPC-A check digit for the first 11 digits. */
export function upcaCheckDigit(data11) {
  const d = cleanDigits(data11);
  if (d.length !== 11) throw new Error('UPC-A needs 11 data digits');
  let sum = 0;
  for (let i = 0; i < 11; i += 1) sum += Number(d[i]) * (i % 2 === 0 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
}

export function isValidEan13(value) {
  const d = String(value ?? '');
  return /^\d{13}$/.test(d) && ean13CheckDigit(d.slice(0, 12)) === d[12];
}

export function isValidUpca(value) {
  const d = String(value ?? '');
  return /^\d{12}$/.test(d) && upcaCheckDigit(d.slice(0, 11)) === d[11];
}

/**
 * One candidate value. `prefixes` may hold several digits blocks (an Italian
 * 80–83 range); one is picked at random, then random filler fills the rest so
 * the total is a full EAN-13 / UPC-A. Code 128 has no check digit, so it is just
 * the prefix plus 8 random digits.
 */
export function generateBarcodeValue({ format, prefixes = [''], rand = Math.random }) {
  const pool = (prefixes.length ? prefixes : ['']).map(cleanDigits);
  const picked = pool[Math.floor(rand() * pool.length)];
  if (format === 'ean13') {
    const prefix = picked.slice(0, 12);
    const data12 = (prefix + randomDigits(12 - prefix.length, rand)).slice(0, 12);
    return data12 + ean13CheckDigit(data12);
  }
  if (format === 'upca') {
    const prefix = picked.slice(0, 11);
    const data11 = (prefix + randomDigits(11 - prefix.length, rand)).slice(0, 11);
    return data11 + upcaCheckDigit(data11);
  }
  // code128 (and any unknown format): free-form string, prefix + 8 digits.
  return picked + randomDigits(8, rand);
}

/**
 * A value no product currently uses. `used` is a Set/array of every barcode and
 * secondary code in the company. Returns null only if every attempt collided
 * (practically impossible for EAN-13), so the caller can say so plainly.
 */
export function generateUnusedBarcode({ format, prefixes, used, rand = Math.random, maxTries = 2000 }) {
  const taken = used instanceof Set ? used : new Set(used ?? []);
  for (let i = 0; i < maxTries; i += 1) {
    const value = generateBarcodeValue({ format, prefixes, rand });
    if (!taken.has(value)) return value;
  }
  return null;
}
