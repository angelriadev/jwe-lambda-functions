'use strict';

const {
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
} = require('../src/errors');

// ── AppError ──────────────────────────────────────────────────────────────────

describe('AppError', () => {
  test('sets message, statusCode, errorCode, and name', () => {
    const err = new AppError('test message', 418, 'TEST_CODE');
    expect(err.message).toBe('test message');
    expect(err.statusCode).toBe(418);
    expect(err.errorCode).toBe('TEST_CODE');
    expect(err.name).toBe('AppError');
  });

  test('is an instance of Error', () => {
    const err = new AppError('msg', 500, 'CODE');
    expect(err).toBeInstanceOf(Error);
  });

  test('captures stack trace when available', () => {
    const err = new AppError('msg', 500, 'CODE');
    expect(err.stack).toBeDefined();
  });

  test('works when Error.captureStackTrace is not available', () => {
    const original = Error.captureStackTrace;
    Error.captureStackTrace = undefined;
    try {
      const err = new AppError('msg', 500, 'CODE');
      expect(err.message).toBe('msg');
    } finally {
      Error.captureStackTrace = original;
    }
  });
});

// ── ValidationError ───────────────────────────────────────────────────────────

describe('ValidationError', () => {
  test('has statusCode 400', () => {
    const err = new ValidationError('bad input', 'BAD_INPUT');
    expect(err.statusCode).toBe(400);
    expect(err.errorCode).toBe('BAD_INPUT');
    expect(err.name).toBe('ValidationError');
  });

  test('is an instance of AppError', () => {
    expect(new ValidationError('x', 'X')).toBeInstanceOf(AppError);
  });
});

// ── PayloadRequiredError ──────────────────────────────────────────────────────

describe('PayloadRequiredError', () => {
  test('has correct errorCode, statusCode, and message', () => {
    const err = new PayloadRequiredError();
    expect(err.errorCode).toBe('PAYLOAD_REQUIRED');
    expect(err.statusCode).toBe(400);
    expect(err.message).toContain('required');
    expect(err.name).toBe('PayloadRequiredError');
  });

  test('is an instance of ValidationError and AppError', () => {
    const err = new PayloadRequiredError();
    expect(err).toBeInstanceOf(ValidationError);
    expect(err).toBeInstanceOf(AppError);
  });
});

// ── InvalidJsonError ──────────────────────────────────────────────────────────

describe('InvalidJsonError', () => {
  test('has correct errorCode, statusCode, and message', () => {
    const err = new InvalidJsonError();
    expect(err.errorCode).toBe('INVALID_JSON');
    expect(err.statusCode).toBe(400);
    expect(err.message).toContain('JSON');
    expect(err.name).toBe('InvalidJsonError');
  });

  test('is an instance of ValidationError', () => {
    expect(new InvalidJsonError()).toBeInstanceOf(ValidationError);
  });
});

// ── PayloadTooLargeError ──────────────────────────────────────────────────────

describe('PayloadTooLargeError', () => {
  test('has correct errorCode, statusCode, and message', () => {
    const err = new PayloadTooLargeError();
    expect(err.errorCode).toBe('PAYLOAD_TOO_LARGE');
    expect(err.statusCode).toBe(400);
    expect(err.message).toContain('1 MB');
    expect(err.name).toBe('PayloadTooLargeError');
  });

  test('is an instance of ValidationError', () => {
    expect(new PayloadTooLargeError()).toBeInstanceOf(ValidationError);
  });
});

// ── TokenRequiredError ────────────────────────────────────────────────────────

describe('TokenRequiredError', () => {
  test('has correct errorCode, statusCode, and message', () => {
    const err = new TokenRequiredError();
    expect(err.errorCode).toBe('TOKEN_REQUIRED');
    expect(err.statusCode).toBe(400);
    expect(err.message).toContain('token');
    expect(err.name).toBe('TokenRequiredError');
  });

  test('is an instance of ValidationError', () => {
    expect(new TokenRequiredError()).toBeInstanceOf(ValidationError);
  });
});

// ── InvalidJweFormatError ─────────────────────────────────────────────────────

describe('InvalidJweFormatError', () => {
  test('has correct errorCode, statusCode, and message', () => {
    const err = new InvalidJweFormatError();
    expect(err.errorCode).toBe('INVALID_JWE_FORMAT');
    expect(err.statusCode).toBe(400);
    expect(err.message).toContain('JWE');
    expect(err.name).toBe('InvalidJweFormatError');
  });

  test('is an instance of ValidationError', () => {
    expect(new InvalidJweFormatError()).toBeInstanceOf(ValidationError);
  });
});

// ── KeyConfigurationError ─────────────────────────────────────────────────────

describe('KeyConfigurationError', () => {
  test('has correct errorCode and statusCode with default message', () => {
    const err = new KeyConfigurationError();
    expect(err.errorCode).toBe('KEY_CONFIG_ERROR');
    expect(err.statusCode).toBe(500);
    expect(err.message).toContain('Key configuration error');
    expect(err.name).toBe('KeyConfigurationError');
  });

  test('accepts a custom message', () => {
    const err = new KeyConfigurationError('custom key error');
    expect(err.message).toBe('custom key error');
    expect(err.errorCode).toBe('KEY_CONFIG_ERROR');
    expect(err.statusCode).toBe(500);
  });

  test('is an instance of AppError', () => {
    expect(new KeyConfigurationError()).toBeInstanceOf(AppError);
  });
});

// ── DecryptionError ───────────────────────────────────────────────────────────

describe('DecryptionError', () => {
  test('has correct errorCode and statusCode with default message', () => {
    const err = new DecryptionError();
    expect(err.errorCode).toBe('DECRYPTION_FAILED');
    expect(err.statusCode).toBe(422);
    expect(err.message).toContain('Decryption failed');
    expect(err.name).toBe('DecryptionError');
  });

  test('accepts a custom message', () => {
    const err = new DecryptionError('custom decryption error');
    expect(err.message).toBe('custom decryption error');
    expect(err.errorCode).toBe('DECRYPTION_FAILED');
    expect(err.statusCode).toBe(422);
  });

  test('is an instance of AppError', () => {
    expect(new DecryptionError()).toBeInstanceOf(AppError);
  });
});

// ── buildErrorResponse ────────────────────────────────────────────────────────

describe('buildErrorResponse', () => {
  test('maps AppError to correct statusCode, errorCode, and message', () => {
    const err = new PayloadRequiredError();
    const response = buildErrorResponse(err);

    expect(response.statusCode).toBe(400);
    expect(response.headers['Content-Type']).toBe('application/json');
    const body = JSON.parse(response.body);
    expect(body.error).toBe('PAYLOAD_REQUIRED');
    expect(body.message).toContain('required');
  });

  test('maps ValidationError subclasses correctly', () => {
    const cases = [
      [new InvalidJsonError(), 400, 'INVALID_JSON'],
      [new PayloadTooLargeError(), 400, 'PAYLOAD_TOO_LARGE'],
      [new TokenRequiredError(), 400, 'TOKEN_REQUIRED'],
      [new InvalidJweFormatError(), 400, 'INVALID_JWE_FORMAT'],
    ];
    for (const [err, status, code] of cases) {
      const response = buildErrorResponse(err);
      expect(response.statusCode).toBe(status);
      expect(JSON.parse(response.body).error).toBe(code);
    }
  });

  test('maps KeyConfigurationError to 500 KEY_CONFIG_ERROR', () => {
    const err = new KeyConfigurationError('key store down');
    const response = buildErrorResponse(err);
    expect(response.statusCode).toBe(500);
    expect(JSON.parse(response.body).error).toBe('KEY_CONFIG_ERROR');
  });

  test('maps DecryptionError to 422 DECRYPTION_FAILED', () => {
    const err = new DecryptionError('bad token');
    const response = buildErrorResponse(err);
    expect(response.statusCode).toBe(422);
    expect(JSON.parse(response.body).error).toBe('DECRYPTION_FAILED');
  });

  test('maps unknown Error to 500 INTERNAL_ERROR', () => {
    const err = new Error('something unexpected');
    const response = buildErrorResponse(err);
    expect(response.statusCode).toBe(500);
    const body = JSON.parse(response.body);
    expect(body.error).toBe('INTERNAL_ERROR');
    expect(body.message).toBe('An unexpected error occurred');
  });

  test('response body is valid JSON string', () => {
    const response = buildErrorResponse(new InvalidJsonError());
    expect(() => JSON.parse(response.body)).not.toThrow();
  });
});

// ── buildSuccessResponse ──────────────────────────────────────────────────────

describe('buildSuccessResponse', () => {
  test('returns correct statusCode, Content-Type header, and JSON body', () => {
    const data = { token: 'abc.def.ghi.jkl.mno' };
    const response = buildSuccessResponse(200, data);

    expect(response.statusCode).toBe(200);
    expect(response.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(response.body)).toEqual(data);
  });

  test('works with any statusCode', () => {
    const response = buildSuccessResponse(201, { created: true });
    expect(response.statusCode).toBe(201);
    expect(JSON.parse(response.body)).toEqual({ created: true });
  });

  test('serializes nested objects correctly', () => {
    const data = { user: { id: 1, roles: ['admin'] }, active: true };
    const response = buildSuccessResponse(200, data);
    expect(JSON.parse(response.body)).toEqual(data);
  });

  test('body is a valid JSON string', () => {
    const response = buildSuccessResponse(200, { ok: true });
    expect(typeof response.body).toBe('string');
    expect(() => JSON.parse(response.body)).not.toThrow();
  });
});
