'use strict';

const { generateKeyPair } = require('jose');
const { KeyConfigurationError } = require('../../shared/src/errors');

// Mock keyLoader before requiring handler
jest.mock('../../shared/src/keyLoader', () => ({
  getPublicKey: jest.fn(),
  getPrivateKey: jest.fn(),
  clearKeyCache: jest.fn(),
}));

const { getPublicKey } = require('../../shared/src/keyLoader');
const { handler } = require('../src/handler');

describe('handler (jose-encryptor)', () => {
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
  });

  const mockContext = { awsRequestId: 'test-request-id' };

  // ── Happy path ──────────────────────────────────────────────────────────────

  test('returns HTTP 200 with a token field for a valid JSON payload (Req 5.1)', async () => {
    const event = { body: JSON.stringify({ userId: 1, name: 'Alice' }) };
    const response = await handler(event, mockContext);

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(typeof body.token).toBe('string');
    expect(body.token.split('.')).toHaveLength(5);
  });

  test('handles direct invocation (no event.body) — normalizes correctly', async () => {
    const event = { userId: 42, data: 'direct' };
    const response = await handler(event, mockContext);

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(typeof body.token).toBe('string');
  });

  test('works without context (local invocation)', async () => {
    const event = { body: JSON.stringify({ test: true }) };
    const response = await handler(event);
    expect(response.statusCode).toBe(200);
  });

  // ── Validation errors ───────────────────────────────────────────────────────

  test('returns HTTP 400 for empty body', async () => {
    const event = { body: '' };
    const response = await handler(event, mockContext);
    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.error).toBe('PAYLOAD_REQUIRED');
  });

  test('returns HTTP 400 for invalid JSON body', async () => {
    const event = { body: 'not-json' };
    const response = await handler(event, mockContext);
    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.error).toBe('INVALID_JSON');
  });

  test('returns HTTP 400 for null body', async () => {
    const event = { body: null };
    const response = await handler(event, mockContext);
    expect(response.statusCode).toBe(400);
  });

  // ── Key configuration errors (Req 5.11, 5.12) ──────────────────────────────

  test('returns HTTP 500 when Key_Store is unavailable (Req 5.11)', async () => {
    getPublicKey.mockRejectedValue(
      new KeyConfigurationError('Key store could not be reached')
    );
    const event = { body: JSON.stringify({ data: 'test' }) };
    const response = await handler(event, mockContext);

    expect(response.statusCode).toBe(500);
    const body = JSON.parse(response.body);
    expect(body.error).toBe('KEY_CONFIG_ERROR');
  });

  test('returns HTTP 500 when public key is malformed (Req 5.12)', async () => {
    getPublicKey.mockRejectedValue(
      new KeyConfigurationError('public key PEM is malformed or cryptographically invalid')
    );
    const event = { body: JSON.stringify({ data: 'test' }) };
    const response = await handler(event, mockContext);

    expect(response.statusCode).toBe(500);
    const body = JSON.parse(response.body);
    expect(body.error).toBe('KEY_CONFIG_ERROR');
  });

  test('returns HTTP 500 for unexpected errors', async () => {
    getPublicKey.mockRejectedValue(new Error('Unexpected failure'));
    const event = { body: JSON.stringify({ data: 'test' }) };
    const response = await handler(event, mockContext);

    expect(response.statusCode).toBe(500);
    const body = JSON.parse(response.body);
    expect(body.error).toBe('INTERNAL_ERROR');
  });
});
