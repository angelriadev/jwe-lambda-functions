'use strict';

const { generateKeyPair } = require('jose');
const { encrypt } = require('../src/crypto');

describe('encrypt', () => {
  let publicKey;
  let privateKey;

  beforeAll(async () => {
    const pair = await generateKeyPair('RSA-OAEP-256', { modulusLength: 2048 });
    publicKey = pair.publicKey;
    privateKey = pair.privateKey;
  });

  // ── Happy path ──────────────────────────────────────────────────────────────

  test('returns a string with exactly 5 dot-separated segments (Req 5.1)', async () => {
    const token = await encrypt({ hello: 'world' }, publicKey);
    expect(typeof token).toBe('string');
    const segments = token.split('.');
    expect(segments).toHaveLength(5);
  });

  test('JWE header contains alg RSA-OAEP-256 and enc A256GCM', async () => {
    const token = await encrypt({ test: true }, publicKey);
    const headerB64 = token.split('.')[0];
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    expect(header.alg).toBe('RSA-OAEP-256');
    expect(header.enc).toBe('A256GCM');
  });

  test('encrypts various JSON types: string, number, boolean, null, array, nested object', async () => {
    const payloads = [
      { str: 'hello' },
      { num: 42 },
      { bool: true },
      { nil: null },
      { arr: [1, 2, 3] },
      { nested: { a: { b: 'deep' } } },
    ];
    for (const payload of payloads) {
      const token = await encrypt(payload, publicKey);
      expect(token.split('.')).toHaveLength(5);
    }
  });

  // ── Non-determinism (Req 2.9) ───────────────────────────────────────────────

  test('encrypting the same payload twice produces different tokens', async () => {
    const payload = { userId: 123, data: 'sensitive' };
    const token1 = await encrypt(payload, publicKey);
    const token2 = await encrypt(payload, publicKey);
    expect(token1).not.toBe(token2);
  });

  test('both tokens from the same payload decrypt to the original', async () => {
    const { compactDecrypt } = require('jose');
    const payload = { key: 'value' };
    const token1 = await encrypt(payload, publicKey);
    const token2 = await encrypt(payload, publicKey);

    const { plaintext: pt1 } = await compactDecrypt(token1, privateKey);
    const { plaintext: pt2 } = await compactDecrypt(token2, privateKey);

    expect(JSON.parse(new TextDecoder().decode(pt1))).toEqual(payload);
    expect(JSON.parse(new TextDecoder().decode(pt2))).toEqual(payload);
  });
});
