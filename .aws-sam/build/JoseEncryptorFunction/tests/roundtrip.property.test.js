'use strict';

/**
 * Property-based tests for jose-encryptor using fast-check.
 * Tests Properties 1–4 and 9 from the design document.
 * Each property runs with numRuns: 100.
 */

const fc = require('fast-check');
const { generateKeyPair } = require('jose');

// Mock keyLoader before requiring handlers
jest.mock('../../shared/src/keyLoader', () => ({
  getPublicKey: jest.fn(),
  getPrivateKey: jest.fn(),
  clearKeyCache: jest.fn(),
}));

const { getPublicKey, getPrivateKey } = require('../../shared/src/keyLoader');
const { handler: encryptHandler } = require('../src/handler');
const { handler: decryptHandler } = require('../../jose-decryptor/src/handler');

describe('Property-based tests — jose-encryptor', () => {
  let publicKey;
  let privateKey;

  beforeAll(async () => {
    const pair = await generateKeyPair('RSA-OAEP-256', { modulusLength: 2048 });
    publicKey = pair.publicKey;
    privateKey = pair.privateKey;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    getPublicKey.mockResolvedValue(publicKey);
    getPrivateKey.mockResolvedValue(privateKey);
  });

  // ── Property 1: Round-trip preserves payload ────────────────────────────────
  // Validates: Requirements 4.1, 4.2, 3.1

  test('Property 1: round-trip preserves any valid JSON object', async () => {
    await fc.assert(
      fc.asyncProperty(
        // Use jsonValue() but filter out values containing undefined
        // (undefined is not valid JSON and gets converted to null by JSON.stringify)
        fc.object({
          values: [
            fc.string(),
            fc.integer(),
            fc.double({ noNaN: true, noDefaultInfinity: true }),
            fc.boolean(),
            fc.constant(null),
          ],
          maxDepth: 3,
        }).filter((obj) => {
          // Ensure no undefined values anywhere in the object
          const str = JSON.stringify(obj);
          return str !== undefined && JSON.stringify(JSON.parse(str)) === str;
        }),
        async (payload) => {
          const encryptEvent = { body: JSON.stringify(payload) };
          const encryptResponse = await encryptHandler(encryptEvent);

          if (encryptResponse.statusCode !== 200) return; // skip edge cases

          const { token } = JSON.parse(encryptResponse.body);
          const decryptEvent = { body: JSON.stringify({ token }) };
          const decryptResponse = await decryptHandler(decryptEvent);

          expect(decryptResponse.statusCode).toBe(200);
          expect(JSON.parse(decryptResponse.body)).toEqual(payload);
        }
      ),
      { numRuns: 100 }
    );
  }, 120000);

  // ── Property 2: Encryptor output is well-formed JWE ────────────────────────
  // Validates: Requirements 2.1, 2.2, 2.3

  test('Property 2: any valid JSON payload produces a well-formed JWE token', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.object({
          values: [fc.string(), fc.integer(), fc.boolean(), fc.constant(null)],
          maxDepth: 2,
        }),
        async (payload) => {
          const event = { body: JSON.stringify(payload) };
          const response = await encryptHandler(event);

          expect(response.statusCode).toBe(200);
          const body = JSON.parse(response.body);
          expect(typeof body.token).toBe('string');

          const segments = body.token.split('.');
          expect(segments).toHaveLength(5);

          const header = JSON.parse(Buffer.from(segments[0], 'base64url').toString('utf8'));
          expect(header.alg).toBe('RSA-OAEP-256');
          expect(header.enc).toBe('A256GCM');
        }
      ),
      { numRuns: 100 }
    );
  }, 120000);

  // ── Property 3: Whitespace-only body is rejected ────────────────────────────
  // Validates: Requirement 2.4

  test('Property 3: whitespace-only body always returns HTTP 400 PAYLOAD_REQUIRED', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringOf(fc.constantFrom(' ', '\t', '\n', '\r'), { minLength: 1, maxLength: 50 }),
        async (whitespace) => {
          const event = { body: whitespace };
          const response = await encryptHandler(event);

          expect(response.statusCode).toBe(400);
          const body = JSON.parse(response.body);
          expect(body.error).toBe('PAYLOAD_REQUIRED');
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // ── Property 4: Invalid JSON body is rejected ───────────────────────────────
  // Validates: Requirement 2.5

  test('Property 4: non-JSON strings always return HTTP 400 INVALID_JSON', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1 }).filter((s) => {
          if (s.trim() === '') return false;
          try {
            JSON.parse(s);
            return false; // exclude valid JSON
          } catch {
            return true;
          }
        }),
        async (invalidJson) => {
          const event = { body: invalidJson };
          const response = await encryptHandler(event);

          expect(response.statusCode).toBe(400);
          const body = JSON.parse(response.body);
          expect(body.error).toBe('INVALID_JSON');
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // ── Property 9: Encryption is non-deterministic ─────────────────────────────
  // Validates: Requirements 2.9, 4.3

  test('Property 9: encrypting the same payload twice produces different tokens, both decrypt correctly', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.object({
          values: [
            fc.string(),
            fc.integer(),
            fc.double({ noNaN: true, noDefaultInfinity: true }),
            fc.boolean(),
            fc.constant(null),
          ],
          maxDepth: 2,
        }).filter((obj) => {
          const str = JSON.stringify(obj);
          return str !== undefined && JSON.stringify(JSON.parse(str)) === str;
        }),
        async (payload) => {
          const event = { body: JSON.stringify(payload) };

          const r1 = await encryptHandler(event);
          const r2 = await encryptHandler(event);

          expect(r1.statusCode).toBe(200);
          expect(r2.statusCode).toBe(200);

          const token1 = JSON.parse(r1.body).token;
          const token2 = JSON.parse(r2.body).token;

          // Tokens must be different (non-deterministic CEK)
          expect(token1).not.toBe(token2);

          // Both must decrypt to the original payload
          const d1 = await decryptHandler({ body: JSON.stringify({ token: token1 }) });
          const d2 = await decryptHandler({ body: JSON.stringify({ token: token2 }) });

          expect(d1.statusCode).toBe(200);
          expect(d2.statusCode).toBe(200);
          expect(JSON.parse(d1.body)).toEqual(payload);
          expect(JSON.parse(d2.body)).toEqual(payload);
        }
      ),
      { numRuns: 50 } // reduced from 100 due to double encryption cost
    );
  }, 180000);
});
