const test = require('node:test');
const assert = require('node:assert/strict');
const { buildKhqrPayload, crc16Ccitt, renderKhqrPngDataUrl } = require('../main/util/khqr');

test('crc16Ccitt matches the standard CCITT-FALSE test vector', () => {
  assert.equal(crc16Ccitt('123456789'), '29B1');
});

test('buildKhqrPayload builds valid static and dynamic EMVCo KHQR strings', () => {
  const staticPayload = buildKhqrPayload({
    accountId: 'ktceramic@aclb',
    merchantName: 'KT Ceramic Co., Ltd',
    merchantCity: 'Phnom Penh',
    amount: 0,
    currency: 'USD',
  });
  assert.ok(staticPayload.startsWith('000201010211'));
  assert.ok(staticPayload.includes('29180014ktceramic@aclb'));
  assert.ok(staticPayload.includes('5303840'));
  assert.ok(staticPayload.includes('5802KH'));
  const expectedStaticCrc = crc16Ccitt(staticPayload.slice(0, -4));
  assert.equal(staticPayload.slice(-4), expectedStaticCrc);

  const dynamicKhr = buildKhqrPayload({
    accountId: '012345678@aba',
    merchantName: 'KT Ceramic',
    merchantCity: 'Phnom Penh',
    amount: 512500,
    currency: 'KHR',
  });
  assert.ok(dynamicKhr.startsWith('000201010212'));
  assert.ok(dynamicKhr.includes('5303116'));
  assert.ok(dynamicKhr.includes('5406512500'));
  const expectedKhrCrc = crc16Ccitt(dynamicKhr.slice(0, -4));
  assert.equal(dynamicKhr.slice(-4), expectedKhrCrc);
});

test('buildKhqrPayload rejects an empty Bakong account id', () => {
  assert.throws(() => buildKhqrPayload({ accountId: '   ', merchantName: 'KT' }), /Bakong Account ID is required/);
});

test('renderKhqrPngDataUrl produces a scannable PNG QR data URL', async () => {
  const res = await renderKhqrPngDataUrl({
    accountId: 'ktceramic@aclb',
    merchantName: 'KT Ceramic',
    merchantCity: 'Phnom Penh',
    amount: 125.5,
    currency: 'USD',
  });
  assert.ok(res.payload.includes('5405125.5'));
  assert.ok(res.dataUrl.startsWith('data:image/png;base64,'));
  assert.ok(res.dataUrl.length > 500);
});
