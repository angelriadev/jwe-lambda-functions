'use strict';

/**
 * Base application error class.
 */
class AppError extends Error {
  constructor(message, statusCode, errorCode) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}

// ─── Validation Errors (HTTP 400) ────────────────────────────────────────────

class ValidationError extends AppError {
  constructor(message, errorCode) {
    super(message, 400, errorCode);
  }
}

class PayloadRequiredError extends ValidationError {
  constructor() {
    super('Request body is required and must not be empty', 'PAYLOAD_REQUIRED');
  }
}

class InvalidJsonError extends ValidationError {
  constructor() {
    super('Request body is not valid JSON', 'INVALID_JSON');
  }
}

class PayloadTooLargeError extends ValidationError {
  constructor() {
    super('Request body exceeds the maximum allowed size of 1 MB', 'PAYLOAD_TOO_LARGE');
  }
}

class TokenRequiredError extends ValidationError {
  constructor() {
    super('JWE token is required and must not be empty', 'TOKEN_REQUIRED');
  }
}

class InvalidJweFormatError extends ValidationError {
  constructor() {
    super('Invalid JWE format: token must have exactly five dot-separated Base64URL segments', 'INVALID_JWE_FORMAT');
  }
}

// ─── Key Configuration Error (HTTP 500) ──────────────────────────────────────

class KeyConfigurationError extends AppError {
  constructor(message) {
    super(message || 'Key configuration error: unable to load cryptographic key', 500, 'KEY_CONFIG_ERROR');
  }
}

// ─── Decryption Error (HTTP 422) ─────────────────────────────────────────────

class DecryptionError extends AppError {
  constructor(message) {
    super(message || 'Decryption failed: the token could not be decrypted with the available key', 422, 'DECRYPTION_FAILED');
  }
}

// ─── Response Builder ─────────────────────────────────────────────────────────

/**
 * Builds a Lambda-compatible HTTP response from an error.
 * @param {Error} err
 * @returns {{ statusCode: number, headers: object, body: string }}
 */
function buildErrorResponse(err) {
  const statusCode = err instanceof AppError ? err.statusCode : 500;
  const errorCode = err instanceof AppError ? err.errorCode : 'INTERNAL_ERROR';
  const message = err instanceof AppError ? err.message : 'An unexpected error occurred';

  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ error: errorCode, message }),
  };
}

/**
 * Builds a Lambda-compatible HTTP success response.
 * @param {number} statusCode
 * @param {object} data
 * @returns {{ statusCode: number, headers: object, body: string }}
 */
function buildSuccessResponse(statusCode, data) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
}

module.exports = {
  AppError,
  ValidationError,
  PayloadRequiredError,
  InvalidJsonError,
  PayloadTooLargeError,
  TokenRequiredError,
  InvalidJweFormatError,
  KeyConfigurationError,
  DecryptionError,
  buildErrorResponse,
  buildSuccessResponse,
};
