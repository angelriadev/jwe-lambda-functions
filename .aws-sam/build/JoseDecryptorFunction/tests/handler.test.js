'use strict';

const {
  generateKeyPair,
  CompactEncrypt,
} = require('jose');

const {
  KeyConfigurationError,
} = require('../../shared/src/errors');

// Mock keyLoader before requiring handler
jest.mock('../../shared/src/keyLoader', () => ({
  getPublicKey: jest.fn(),
  getPrivateKey: jest.fn(),
  clearKeyCache: jest.fn(),
}));

const {
  getPrivateKey,
} = require('../../shared/src/keyLoader');

const {
  handler,
} = require('../src/handler');

// Silencia console.error durante tests
const consoleErrorSpy = jest
  .spyOn(console, 'error')
  .mockImplementation(() => {});

describe('handler (jose-decryptor)', () => {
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

    getPrivateKey.mockResolvedValue(
      privateKey
    );
  });

  afterAll(() => {
    consoleErrorSpy.mockRestore();
  });

  const mockContext = {
    awsRequestId: 'test-request-id',
  };

  /**
   * Helper: encrypt a payload with a given public key.
   */
  async function encryptPayload(
    payload,
    pubKey
  ) {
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

  // ── Happy path ────────────────────────────────────────────────────────────

  test(
    'returns HTTP 200 with the original payload for a valid JWE token (Req 5.4)',
    async () => {
      const original = {
        userId: 42,
        name: 'Alice',
      };

      const token = await encryptPayload(
        original,
        publicKey
      );

      const event = {
        body: JSON.stringify({ token }),
      };

      const response = await handler(
        event,
        mockContext
      );

      expect(response.statusCode).toBe(
        200
      );

      const body = JSON.parse(
        response.body
      );

      expect(body).toEqual(original);
    }
  );

  test(
    'handles direct invocation with { token: "..." } format',
    async () => {
      const original = {
        data: 'direct-invocation',
      };

      const token = await encryptPayload(
        original,
        publicKey
      );

      const event = {
        token,
      };

      const response = await handler(
        event,
        mockContext
      );

      expect(response.statusCode).toBe(
        200
      );

      expect(
        JSON.parse(response.body)
      ).toEqual(original);
    }
  );

  test(
    'works without context (local invocation)',
    async () => {
      const original = {
        test: true,
      };

      const token = await encryptPayload(
        original,
        publicKey
      );

      const event = {
        body: JSON.stringify({ token }),
      };

      const response = await handler(event);

      expect(response.statusCode).toBe(
        200
      );
    }
  );

  // ── Validation errors ────────────────────────────────────────────────────

  test(
    'returns HTTP 400 TOKEN_REQUIRED for null body (Req 5.5)',
    async () => {
      const event = {
        body: null,
      };

      const response = await handler(
        event,
        mockContext
      );

      expect(response.statusCode).toBe(
        400
      );

      const body = JSON.parse(
        response.body
      );

      expect(body.error).toBe(
        'TOKEN_REQUIRED'
      );
    }
  );

  test(
    'returns HTTP 400 TOKEN_REQUIRED for empty body string',
    async () => {
      const event = {
        body: '',
      };

      const response = await handler(
        event,
        mockContext
      );

      expect(response.statusCode).toBe(
        400
      );

      const body = JSON.parse(
        response.body
      );

      expect(body.error).toBe(
        'TOKEN_REQUIRED'
      );
    }
  );

  test(
    'returns HTTP 400 INVALID_JWE_FORMAT for malformed JWE token (Req 5.6)',
    async () => {
      const event = {
        body: JSON.stringify({
          token: 'only.four.segments.here',
        }),
      };

      const response = await handler(
        event,
        mockContext
      );

      expect(response.statusCode).toBe(
        400
      );

      const body = JSON.parse(
        response.body
      );

      expect(body.error).toBe(
        'INVALID_JWE_FORMAT'
      );
    }
  );

  // ── Decryption errors ────────────────────────────────────────────────────

  test(
    'returns HTTP 422 for JWE encrypted with a different key (Req 5.7)',
    async () => {
      const token = await encryptPayload(
        { secret: 'data' },
        altPublicKey
      );

      const event = {
        body: JSON.stringify({ token }),
      };

      const response = await handler(
        event,
        mockContext
      );

      expect(response.statusCode).toBe(
        422
      );

      const body = JSON.parse(
        response.body
      );

      expect(body.error).toBe(
        'DECRYPTION_FAILED'
      );
    }
  );

  // ── Key configuration errors ─────────────────────────────────────────────

  test(
    'returns HTTP 500 when Key_Store is unavailable (Req 5.11)',
    async () => {
      getPrivateKey.mockRejectedValue(
        new KeyConfigurationError(
          'Key store could not be reached'
        )
      );

      const token = await encryptPayload(
        { x: 1 },
        publicKey
      );

      const event = {
        body: JSON.stringify({ token }),
      };

      const response = await handler(
        event,
        mockContext
      );

      expect(response.statusCode).toBe(
        500
      );

      const body = JSON.parse(
        response.body
      );

      expect(body.error).toBe(
        'KEY_CONFIG_ERROR'
      );
    }
  );

  test(
    'returns HTTP 500 when private key is malformed (Req 5.12)',
    async () => {
      getPrivateKey.mockRejectedValue(
        new KeyConfigurationError(
          'private key PEM is malformed or cryptographically invalid'
        )
      );

      const token = await encryptPayload(
        { x: 1 },
        publicKey
      );

      const event = {
        body: JSON.stringify({ token }),
      };

      const response = await handler(
        event,
        mockContext
      );

      expect(response.statusCode).toBe(
        500
      );

      const body = JSON.parse(
        response.body
      );

      expect(body.error).toBe(
        'KEY_CONFIG_ERROR'
      );
    }
  );

  test(
    'returns HTTP 500 for unexpected errors',
    async () => {
      getPrivateKey.mockRejectedValue(
        new Error('Unexpected failure')
      );

      const token = await encryptPayload(
        { x: 1 },
        publicKey
      );

      const event = {
        body: JSON.stringify({ token }),
      };

      const response = await handler(
        event,
        mockContext
      );

      expect(response.statusCode).toBe(
        500
      );

      const body = JSON.parse(
        response.body
      );

      expect(body.error).toBe(
        'INTERNAL_ERROR'
      );
    }
  );
});