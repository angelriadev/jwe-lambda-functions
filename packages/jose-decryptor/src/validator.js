'use strict';

const {
  TokenRequiredError,
  InvalidJweFormatError,
} = require('../../shared/src/errors');

/**
 * Validates the raw request body as a JWE token string.
 * A valid JWE Compact Serialization has exactly 5 dot-separated Base64URL segments.
 * @param {string|null|undefined} rawBody
 * @returns {string} The validated JWE token string
 * @throws {TokenRequiredError} if body is missing or empty
 * @throws {InvalidJweFormatError} if token does not have exactly 5 dot-separated segments
 */
function validateToken(rawBody) {
  // Only null/undefined trigger TOKEN_REQUIRED
  if (rawBody === null || rawBody === undefined) {
    throw new TokenRequiredError();
  }

  // Any non-null string that doesn't have exactly 5 dot-separated segments
  // (including empty strings and whitespace-only strings) is INVALID_JWE_FORMAT
  const token = typeof rawBody === 'string' ? rawBody.trim() : String(rawBody);

  const segments = token.split('.');
  if (segments.length !== 5) {
    throw new InvalidJweFormatError();
  }

  return token;
}

module.exports = { validateToken };
