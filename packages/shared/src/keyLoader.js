'use strict';

const { importSPKI, importPKCS8 } = require('jose');
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const { KeyConfigurationError } = require('./errors');

// In-memory cache for warm Lambda container reuse
let cachedPublicKey = null;
let cachedPrivateKey = null;

// Lazy-initialized Secrets Manager client
let secretsClient = null;

function getSecretsClient() {
  if (!secretsClient) {
    secretsClient = new SecretsManagerClient({
      region: process.env.AWS_REGION || 'us-east-1',
    });
  }
  return secretsClient;
}

/**
 * Fetches a secret string from AWS Secrets Manager.
 * @param {string} secretName
 * @returns {Promise<string>}
 */
async function fetchSecretValue(secretName) {
  try {
    const client = getSecretsClient();
    const command = new GetSecretValueCommand({ SecretId: secretName });
    const response = await client.send(command);
    if (response.SecretString) {
      return response.SecretString;
    }
    throw new KeyConfigurationError(`Secret '${secretName}' does not contain a string value`);
  } catch (err) {
    if (err instanceof KeyConfigurationError) throw err;
    throw new KeyConfigurationError(
      `Key store could not be reached: failed to retrieve secret '${secretName}': ${err.message}`
    );
  }
}

/**
 * Loads the RSA public key for encryption.
 * Priority: PUBLIC_KEY_PEM env var → Secrets Manager (PUBLIC_KEY_SECRET_NAME)
 * @returns {Promise<CryptoKey>}
 */
async function getPublicKey() {
  if (cachedPublicKey) return cachedPublicKey;

  let pem = process.env.PUBLIC_KEY_PEM;

  if (!pem) {
    const secretName = process.env.PUBLIC_KEY_SECRET_NAME;
    if (!secretName) {
      throw new KeyConfigurationError(
        'Key configuration error: PUBLIC_KEY_PEM or PUBLIC_KEY_SECRET_NAME environment variable must be set'
      );
    }
    pem = await fetchSecretValue(secretName);
  }

  if (!pem || pem.trim() === '') {
    throw new KeyConfigurationError('Key configuration error: public key PEM is empty or absent');
  }

  try {
    cachedPublicKey = await importSPKI(pem.trim(), 'RSA-OAEP-256');
    return cachedPublicKey;
  } catch (err) {
    throw new KeyConfigurationError(
      `Key configuration error: public key PEM is malformed or cryptographically invalid: ${err.message}`
    );
  }
}

/**
 * Loads the RSA private key for decryption.
 * Priority: PRIVATE_KEY_PEM env var → Secrets Manager (PRIVATE_KEY_SECRET_NAME)
 * @returns {Promise<CryptoKey>}
 */
async function getPrivateKey() {
  if (cachedPrivateKey) return cachedPrivateKey;

  let pem = process.env.PRIVATE_KEY_PEM;

  if (!pem) {
    const secretName = process.env.PRIVATE_KEY_SECRET_NAME;
    if (!secretName) {
      throw new KeyConfigurationError(
        'Key configuration error: PRIVATE_KEY_PEM or PRIVATE_KEY_SECRET_NAME environment variable must be set'
      );
    }
    pem = await fetchSecretValue(secretName);
  }

  if (!pem || pem.trim() === '') {
    throw new KeyConfigurationError('Key configuration error: private key PEM is empty or absent');
  }

  try {
    cachedPrivateKey = await importPKCS8(pem.trim(), 'RSA-OAEP-256');
    return cachedPrivateKey;
  } catch (err) {
    throw new KeyConfigurationError(
      `Key configuration error: private key PEM is malformed or cryptographically invalid: ${err.message}`
    );
  }
}

/**
 * Clears the in-memory key cache. Used in tests to reset state between test cases.
 */
function clearKeyCache() {
  cachedPublicKey = null;
  cachedPrivateKey = null;
  secretsClient = null;
}

module.exports = { getPublicKey, getPrivateKey, clearKeyCache };
