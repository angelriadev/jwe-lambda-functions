'use strict';

const {
  PayloadRequiredError,
  InvalidJsonError,
  PayloadTooLargeError,
} = require('../../shared/src/errors');

const MAX_BODY_SIZE_BYTES = 1_048_576; // 1 MB

/**
 * Validates and parses the raw request body as a JSON payload.
 * @param {string|null|undefined} rawBody
 * @returns {Record<string, unknown>} Parsed JSON object
 * @throws {PayloadRequiredError} if body is missing, empty, or whitespace-only
 * @throws {InvalidJsonError} if body is not valid JSON
 * @throws {PayloadTooLargeError} if body exceeds 1 MB
 */
function validateAndParse(rawBody) {
  // Check for missing, empty, or whitespace-only body
  if (rawBody === null || rawBody === undefined || rawBody.trim() === '') {
    throw new PayloadRequiredError();
  }

  // Check size limit (in bytes, using UTF-8 encoding)
  const byteLength = Buffer.byteLength(rawBody, 'utf8');
  if (byteLength > MAX_BODY_SIZE_BYTES) {
    throw new PayloadTooLargeError();
  }

  // Attempt JSON parse
  try {
    return JSON.parse(rawBody);
  } catch {
    throw new InvalidJsonError();
  }
}

module.exports = { validateAndParse };
