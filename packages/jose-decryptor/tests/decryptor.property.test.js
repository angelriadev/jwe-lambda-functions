'use strict';

/**
 * Property-based tests for jose-decryptor using fast-check.
 */

const fc = require('fast-check');

const {
  generateKeyPair,
  CompactEncrypt,
} = require('jose');

// Silencia console.error del handler durante tests
const consoleErrorSpy = jest
  .spyOn(console, 'error')
  .mockImplementation(() => {});

jest.mock('../../shared/src/keyLoader', () => ({
  getPublicKey: jest.fn(),
  getPrivateKey: jest.fn(),
  clearKeyCache: jest.fn(),
}));

const {
  getPublicKey,
  getPrivateKey,
} = require('../../shared/src/keyLoader');

const {
  handler: encryptHandler,
} = require('../../jose-encryptor/src/handler');

const {
  handler: decryptHandler,
} = require('../src/handler');

describe('Property-based tests — jose-decryptor', () => {
  let publicKey;
  let privateKey;
  let altPublicKey;

  beforeAll(async () => {
    const pair = await generateKeyPair(
      'RSA-OAEP-256',
      {
        modulusLength: 2048,
      }
    );

    publicKey = pair.publicKey;
    privateKey = pair.privateKey;

    const altPair = await generateKeyPair(
      'RSA-OAEP-256',
      {
        modulusLength: 2048,
      }
    );

    altPublicKey = altPair.publicKey;
  });

  beforeEach(() => {
    jest.clearAllMocks();

    getPublicKey.mockResolvedValue(publicKey);
    getPrivateKey.mockResolvedValue(privateKey);
  });

  afterAll(() => {
    consoleErrorSpy.mockRestore();
  });

  /**
   * Helper: encrypt directly.
   */
  async function encryptDirect(payload, pubKey) {
    const plaintext = new TextEncoder().encode(
      JSON.stringify(payload)
    );

    return new CompactEncrypt(plaintext)
      .setProtectedHeader({
        alg: 'RSA-OAEP-256',
        enc: 'A256GCM',
      })
      .encrypt(pubKey);
  }

  // ---------------------------------------------------------------------------
  // Property 5
  // ---------------------------------------------------------------------------

  test(
    'Property 5: malformed public key returns KEY_CONFIG_ERROR',
    async () => {
      const {
        KeyConfigurationError,
      } = require('../../shared/src/errors');

      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1 }).filter(
            (s) => !s.includes('BEGIN PUBLIC KEY')
          ),
          async (fakePem) => {
            getPublicKey.mockRejectedValueOnce(
              new KeyConfigurationError(
                `Malformed PEM: ${fakePem.slice(0, 20)}`
              )
            );

            const response = await encryptHandler({
              body: JSON.stringify({
                data: 'test',
              }),
            });

            expect(response.statusCode).toBe(500);

            const body = JSON.parse(response.body);

            expect(body.error).toBe(
              'KEY_CONFIG_ERROR'
            );
          }
        ),
        { numRuns: 100 }
      );
    },
    30000
  );

  // ---------------------------------------------------------------------------
  // Property 6
  // ---------------------------------------------------------------------------

  test(
    'Property 6: malformed private key returns KEY_CONFIG_ERROR',
    async () => {
      const {
        KeyConfigurationError,
      } = require('../../shared/src/errors');

      const validToken = await encryptDirect(
        { x: 1 },
        publicKey
      );

      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1 }).filter(
            (s) => !s.includes('BEGIN PRIVATE KEY')
          ),
          async (fakePem) => {
            getPrivateKey.mockRejectedValueOnce(
              new KeyConfigurationError(
                `Malformed PEM: ${fakePem.slice(0, 20)}`
              )
            );

            const response = await decryptHandler({
              body: JSON.stringify({
                token: validToken,
              }),
            });

            expect(response.statusCode).toBe(500);

            const body = JSON.parse(response.body);

            expect(body.error).toBe(
              'KEY_CONFIG_ERROR'
            );
          }
        ),
        { numRuns: 100 }
      );
    },
    30000
  );

  // ---------------------------------------------------------------------------
  // Property 7
  // ---------------------------------------------------------------------------

  test(
    'Property 7: malformed JWE returns INVALID_JWE_FORMAT',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1 }).filter(
            (s) => s.split('.').length !== 5
          ),
          async (badToken) => {
            const response = await decryptHandler({
              body: JSON.stringify({
                token: badToken,
              }),
            });

            expect(response.statusCode).toBe(400);

            const body = JSON.parse(response.body);

            expect(body.error).toBe(
              'INVALID_JWE_FORMAT'
            );
          }
        ),
        { numRuns: 100 }
      );
    },
    30000
  );

  // ---------------------------------------------------------------------------
  // Property 8
  // ---------------------------------------------------------------------------

  test(
    'Property 8: wrong-key JWE returns DECRYPTION_FAILED',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.dictionary(
            fc.string({
              minLength: 1,
              maxLength: 10,
            }),
            fc.oneof(
              fc.string(),
              fc.integer(),
              fc.boolean(),
              fc.constant(null)
            ),
            {
              maxKeys: 5,
            }
          ),
          async (payload) => {
            const token = await encryptDirect(
              payload,
              altPublicKey
            );

            const response = await decryptHandler({
              body: JSON.stringify({
                token,
              }),
            });

            expect(response.statusCode).toBe(422);

            const body = JSON.parse(response.body);

            expect(body.error).toBe(
              'DECRYPTION_FAILED'
            );
          }
        ),
        { numRuns: 50 }
      );
    },
    120000
  );
});