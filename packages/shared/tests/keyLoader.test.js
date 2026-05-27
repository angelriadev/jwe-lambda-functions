'use strict';

const { generateKeyPair, exportSPKI, exportPKCS8 } = require('jose');

/**
 * keyLoader tests.
 *
 * Strategy: jest.resetModules() in beforeEach clears the module cache so each
 * test gets a fresh keyLoader with an empty in-memory cache. Because resetModules
 * also clears the mock registry, we re-require the mock and the module under test
 * inside each test (or use a helper that does so).
 */

describe('keyLoader', () => {
  let publicKeyPem;
  let privateKeyPem;

  beforeAll(async () => {
    const pair = await generateKeyPair('RSA-OAEP-256', { modulusLength: 2048 });
    publicKeyPem = await exportSPKI(pair.publicKey);
    privateKeyPem = await exportPKCS8(pair.privateKey);
  });

  beforeEach(() => {
    jest.resetModules();
    delete process.env.PUBLIC_KEY_PEM;
    delete process.env.PRIVATE_KEY_PEM;
    delete process.env.PUBLIC_KEY_SECRET_NAME;
    delete process.env.PRIVATE_KEY_SECRET_NAME;
  });

  /**
   * Sets up a fresh mock for @aws-sdk/client-secrets-manager and returns
   * the mockSend function and a freshly-required keyLoader.
   */
  function setupWithMock(secretResponse) {
    const mockSend = jest.fn().mockResolvedValue(secretResponse);
    jest.doMock('@aws-sdk/client-secrets-manager', () => ({
      SecretsManagerClient: jest.fn().mockImplementation(() => ({ send: mockSend })),
      GetSecretValueCommand: jest.fn().mockImplementation((params) => ({ params })),
    }));
    const keyLoader = require('../src/keyLoader');
    return { mockSend, keyLoader };
  }

  function setupWithMockError(error) {
    const mockSend = jest.fn().mockRejectedValue(error);
    jest.doMock('@aws-sdk/client-secrets-manager', () => ({
      SecretsManagerClient: jest.fn().mockImplementation(() => ({ send: mockSend })),
      GetSecretValueCommand: jest.fn().mockImplementation((params) => ({ params })),
    }));
    const keyLoader = require('../src/keyLoader');
    return { mockSend, keyLoader };
  }

  // ── getPublicKey ─────────────────────────────────────────────────────────────

  describe('getPublicKey', () => {
    test('loads public key from PUBLIC_KEY_PEM environment variable (Req 1.2)', async () => {
      process.env.PUBLIC_KEY_PEM = publicKeyPem;
      const { getPublicKey } = require('../src/keyLoader');
      const key = await getPublicKey();
      expect(key).toBeDefined();
      expect(typeof key).toBe('object');
    });

    test('loads public key from Secrets Manager when PUBLIC_KEY_PEM is not set (Req 1.2)', async () => {
      process.env.PUBLIC_KEY_SECRET_NAME = '/jwe-lambda/public-key';
      const { mockSend, keyLoader } = setupWithMock({ SecretString: publicKeyPem });

      const key = await keyLoader.getPublicKey();
      expect(key).toBeDefined();
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    test('returns cached key on second call (warm start)', async () => {
      process.env.PUBLIC_KEY_PEM = publicKeyPem;
      const { getPublicKey } = require('../src/keyLoader');

      const key1 = await getPublicKey();
      const key2 = await getPublicKey();

      expect(key1).toBe(key2); // same reference = cached
    });

    test('throws KeyConfigurationError when Secrets Manager fails (Req 1.4)', async () => {
      process.env.PUBLIC_KEY_SECRET_NAME = '/jwe-lambda/public-key';
      const { keyLoader } = setupWithMockError(new Error('Connection refused'));
      const { KeyConfigurationError } = require('../src/errors');

      await expect(keyLoader.getPublicKey()).rejects.toThrow(KeyConfigurationError);
    });

    test('throws KeyConfigurationError when Secrets Manager returns no SecretString', async () => {
      process.env.PUBLIC_KEY_SECRET_NAME = '/jwe-lambda/public-key';
      const { keyLoader } = setupWithMock({ SecretBinary: Buffer.from('binary') });
      const { KeyConfigurationError } = require('../src/errors');

      await expect(keyLoader.getPublicKey()).rejects.toThrow(KeyConfigurationError);
    });

    test('throws KeyConfigurationError when PUBLIC_KEY_PEM is malformed (Req 1.7)', async () => {
      process.env.PUBLIC_KEY_PEM = 'not-a-valid-pem';
      const { getPublicKey } = require('../src/keyLoader');
      const { KeyConfigurationError } = require('../src/errors');

      await expect(getPublicKey()).rejects.toThrow(KeyConfigurationError);
    });

    test('throws KeyConfigurationError when neither env var nor secret name is set', async () => {
      const { getPublicKey } = require('../src/keyLoader');
      const { KeyConfigurationError } = require('../src/errors');

      await expect(getPublicKey()).rejects.toThrow(KeyConfigurationError);
    });

    test('KeyConfigurationError has correct statusCode and errorCode', async () => {
      process.env.PUBLIC_KEY_PEM = 'bad-pem';
      const { getPublicKey } = require('../src/keyLoader');

      try {
        await getPublicKey();
        fail('should have thrown');
      } catch (err) {
        expect(err.statusCode).toBe(500);
        expect(err.errorCode).toBe('KEY_CONFIG_ERROR');
      }
    });
  });

  // ── getPrivateKey ────────────────────────────────────────────────────────────

  describe('getPrivateKey', () => {
    test('loads private key from PRIVATE_KEY_PEM environment variable (Req 1.3)', async () => {
      process.env.PRIVATE_KEY_PEM = privateKeyPem;
      const { getPrivateKey } = require('../src/keyLoader');
      const key = await getPrivateKey();
      expect(key).toBeDefined();
      expect(typeof key).toBe('object');
    });

    test('loads private key from Secrets Manager when PRIVATE_KEY_PEM is not set (Req 1.3)', async () => {
      process.env.PRIVATE_KEY_SECRET_NAME = '/jwe-lambda/private-key';
      const { mockSend, keyLoader } = setupWithMock({ SecretString: privateKeyPem });

      const key = await keyLoader.getPrivateKey();
      expect(key).toBeDefined();
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    test('returns cached key on second call (warm start)', async () => {
      process.env.PRIVATE_KEY_PEM = privateKeyPem;
      const { getPrivateKey } = require('../src/keyLoader');

      const key1 = await getPrivateKey();
      const key2 = await getPrivateKey();

      expect(key1).toBe(key2);
    });

    test('throws KeyConfigurationError when Secrets Manager fails (Req 1.5)', async () => {
      process.env.PRIVATE_KEY_SECRET_NAME = '/jwe-lambda/private-key';
      const { keyLoader } = setupWithMockError(new Error('Timeout'));
      const { KeyConfigurationError } = require('../src/errors');

      await expect(keyLoader.getPrivateKey()).rejects.toThrow(KeyConfigurationError);
    });

    test('throws KeyConfigurationError when PRIVATE_KEY_PEM is malformed (Req 1.7)', async () => {
      process.env.PRIVATE_KEY_PEM = 'not-a-valid-pem';
      const { getPrivateKey } = require('../src/keyLoader');
      const { KeyConfigurationError } = require('../src/errors');

      await expect(getPrivateKey()).rejects.toThrow(KeyConfigurationError);
    });

    test('throws KeyConfigurationError when neither env var nor secret name is set', async () => {
      const { getPrivateKey } = require('../src/keyLoader');
      const { KeyConfigurationError } = require('../src/errors');

      await expect(getPrivateKey()).rejects.toThrow(KeyConfigurationError);
    });
  });

  // ── clearKeyCache ────────────────────────────────────────────────────────────

  describe('clearKeyCache', () => {
    test('clears cached keys so next call reloads from source', async () => {
      process.env.PUBLIC_KEY_PEM = publicKeyPem;
      const { getPublicKey, clearKeyCache } = require('../src/keyLoader');

      const key1 = await getPublicKey();
      clearKeyCache();
      const key2 = await getPublicKey();

      // After clearing cache, a new key object is created (different reference)
      expect(key1).not.toBe(key2);
    });
  });
});
