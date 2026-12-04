/**
 * EMVCo Merchant-Presented Mode Bakong KHQR payload & QR code renderer.
 *
 * Pure TLV formatting + CRC-16/CCITT-FALSE, plus `bwip-js` PNG data URL rendering
 * so Bakong / ABA / ACLEDA / Wing apps can scan the generated QR code reliably.
 */
const bwipjs = require('bwip-js');

function tlv(tag, value) {
  const str = String(value ?? '');
  const len = Buffer.byteLength(str, 'utf8');
  if (len > 99) {
    throw new Error(`KHQR field ${tag} exceeds 99 bytes`);
  }
  return `${tag}${String(len).padStart(2, '0')}${str}`;
}

function cleanAscii(value, maxLen, fallback = '') {
  const cleaned = String(value || '')
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

/**
 * CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection, no final XOR).
 * Returns uppercase 4-character hex string.
 */
function crc16Ccitt(input) {
  let crc = 0xFFFF;
  const buf = Buffer.from(String(input), 'utf8');
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= (buf[i] << 8);
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
      } else {
        crc = (crc << 1) & 0xFFFF;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function formatAmount(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (currency === 'KHR') return String(Math.round(n));
  // Trim trailing zeros if integer or keep up to 2 decimal places per EMVCo spec
  const fixed = n.toFixed(2);
  return fixed.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
}

/**
 * Build a compliant Bakong KHQR payload string.
 */
function buildKhqrPayload({
  accountId = '',
  merchantName = 'KT Ceramic',
  merchantCity = 'Phnom Penh',
  amount = 0,
  currency = 'USD',
  billNumber = '',
} = {}) {
  const acct = String(accountId || '').trim();
  if (!acct) {
    throw new Error('Bakong Account ID is required to generate a KHQR code.');
  }
  const cur = String(currency || 'USD').toUpperCase() === 'KHR' ? 'KHR' : 'USD';
  const formattedAmount = formatAmount(amount, cur);
  const pointOfInitiation = formattedAmount ? '12' : '11';

  // Tag 29: Bakong Merchant/Individual Account Information (sub-tag 00 = account ID)
  const merchantAccountInfo = tlv('00', acct.slice(0, 99));

  const parts = [
    tlv('00', '01'),
    tlv('01', pointOfInitiation),
    tlv('29', merchantAccountInfo),
    tlv('52', '5999'),
    tlv('53', cur === 'KHR' ? '116' : '840'),
  ];
  if (formattedAmount) {
    parts.push(tlv('54', formattedAmount));
  }
  parts.push(tlv('58', 'KH'));
  parts.push(tlv('59', cleanAscii(merchantName, 25, 'MERCHANT')));
  parts.push(tlv('60', cleanAscii(merchantCity, 15, 'Phnom Penh')));

  const bill = cleanAscii(billNumber, 25, '');
  if (bill) {
    parts.push(tlv('62', tlv('01', bill)));
  }

  const body = `${parts.join('')}6304`;
  return `${body}${crc16Ccitt(body)}`;
}

async function renderKhqrPngDataUrl(opts = {}) {
  const payload = buildKhqrPayload(opts);
  const png = await bwipjs.toBuffer({
    bcid: 'qrcode',
    text: payload,
    scale: 6,
    eclevel: 'M',
    paddingwidth: 4,
    paddingheight: 4,
    backgroundcolor: 'ffffff',
  });
  return {
    payload,
    dataUrl: `data:image/png;base64,${png.toString('base64')}`,
  };
}

module.exports = {
  buildKhqrPayload,
  crc16Ccitt,
  renderKhqrPngDataUrl,
};
