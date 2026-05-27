'use strict';

const { CompactEncrypt } = require('jose');

/**
 * Encrypts a JSON payload as a JWE Compact Serialization token.
 * Uses RSA-OAEP-256 for key encryption and A256GCM for content encryption.
 * A unique 256-bit CEK is generated per operation by the jose library.
 * @param {Record<string, unknown>} payload - JSON object to encrypt
 * @param {CryptoKey} publicKey - RSA public key for encryption
 * @returns {Promise<string>} JWE Compact Serialization token (5 dot-separated segments)
 */
async function encrypt(payload, publicKey) {
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));

  const jwe = await new CompactEncrypt(plaintext)
    .setProtectedHeader({ alg: 'RSA-OAEP-256', enc: 'A256GCM' })
    .encrypt(publicKey);

  return jwe;
}

module.exports = { encrypt };
