'use strict';

const { generateKeyPair, CompactEncrypt } = require('jose');
const { decrypt } = require('../src/crypto');
const { DecryptionError } = require('../../shared/src/errors');

describe('decrypt', () => {
  let publicKey;
  let privateKey;
  let altPublicKey;
  let altPrivateKey;

  beforeAll(async () => {
    const pair = await generateKeyPair('RSA-OAEP-256', { modulusLength: 2048 });
    publicKey = pair.publicKey;
    privateKey = pair.privateKey;

    const altPair = await generateKeyPair('RSA-OAEP-256', { modulusLength: 2048 });
    altPublicKey = altPair.publicKey;
    altPrivateKey = altPair.privateKey;
  });

  /**
   * Helper: encrypt a payload with a given public key.
   */
  async function encryptPayload(payload, pubKey) {
    const plaintext = new TextEncoder().encode(JSON.stringify(payload));
    return new CompactEncrypt(plaintext)
      .setProtectedHeader({ alg: 'RSA-OAEP-256', enc: 'A256GCM' })
      .encrypt(pubKey);
  }

  // ── Happy path ──────────────────────────────────────────────────────────────

  test('decrypts a valid token and returns the original payload (Req 5.4)', async () => {
    const original = { userId: 42, name: 'Alice' };
    const token = await encryptPayload(original, publicKey);
    const result = await decrypt(token, privateKey);
    expect(result).toEqual(original);
  });

  test('preserves nested objects, arrays, booleans, numbers, and null', async () => {
    const original = {
      str: 'hello',
      num: 3.14,
      bool: false,
      nil: null,
      arr: [1, 'two', true],
      nested: { a: { b: 'deep' } },
    };
    const token = await encryptPayload(original, publicKey);
    const result = await decrypt(token, privateKey);
    expect(result).toEqual(original);
  });

  // ── DecryptionError ─────────────────────────────────────────────────────────

  test('throws DecryptionError when token was encrypted with a different key (Req 5.7)', async () => {
    const token = await encryptPayload({ secret: 'data' }, altPublicKey);
    await expect(decrypt(token, privateKey)).rejects.toThrow(DecryptionError);
  });

  test('DecryptionError has correct errorCode and statusCode', async () => {
    const token = await encryptPayload({ x: 1 }, altPublicKey);
    try {
      await decrypt(token, privateKey);
    } catch (err) {
      expect(err.errorCode).toBe('DECRYPTION_FAILED');
      expect(err.statusCode).toBe(422);
    }
  });

  test('throws DecryptionError for a corrupted ciphertext segment', async () => {
    const token = await encryptPayload({ data: 'test' }, publicKey);
    const parts = token.split('.');
    // Corrupt the ciphertext (4th segment)
    parts[3] = 'CORRUPTED_CIPHERTEXT_AAAA';
    const corruptedToken = parts.join('.');
    await expect(decrypt(corruptedToken, privateKey)).rejects.toThrow(DecryptionError);
  });
});
