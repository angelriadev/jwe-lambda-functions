'use strict';

const { compactDecrypt } = require('jose');
const { DecryptionError } = require('../../shared/src/errors');

/**
 * Decrypts a JWE Compact Serialization token using the provided RSA private key.
 * @param {string} token - JWE Compact Serialization token
 * @param {CryptoKey} privateKey - RSA private key for decryption
 * @returns {Promise<Record<string, unknown>>} Decrypted JSON payload
 * @throws {DecryptionError} if decryption fails for any reason
 */
async function decrypt(token, privateKey) {
  try {
    const { plaintext } = await compactDecrypt(token, privateKey);
    const decoded = new TextDecoder().decode(plaintext);
    return JSON.parse(decoded);
  } catch (err) {
    if (err instanceof DecryptionError) throw err;
    throw new DecryptionError(
      `Decryption failed: ${err.message}`
    );
  }
}

module.exports = { decrypt };
