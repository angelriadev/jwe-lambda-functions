'use strict';

const { validateAndParse } = require('../src/validator');
const {
  PayloadRequiredError,
  InvalidJsonError,
  PayloadTooLargeError,
} = require('../../shared/src/errors');

describe('validateAndParse', () => {
  // ── Happy path ──────────────────────────────────────────────────────────────

  test('returns parsed object for a valid JSON body', () => {
    const result = validateAndParse('{"userId":1,"name":"Alice"}');
    expect(result).toEqual({ userId: 1, name: 'Alice' });
  });

  test('returns parsed object for a nested JSON body', () => {
    const result = validateAndParse('{"a":{"b":[1,2,3]},"c":null}');
    expect(result).toEqual({ a: { b: [1, 2, 3] }, c: null });
  });

  test('returns parsed object for a JSON array', () => {
    const result = validateAndParse('[1,"two",true,null]');
    expect(result).toEqual([1, 'two', true, null]);
  });

  // ── PAYLOAD_REQUIRED ────────────────────────────────────────────────────────

  test('throws PayloadRequiredError for null body (Req 5.2)', () => {
    expect(() => validateAndParse(null)).toThrow(PayloadRequiredError);
  });

  test('throws PayloadRequiredError for undefined body', () => {
    expect(() => validateAndParse(undefined)).toThrow(PayloadRequiredError);
  });

  test('throws PayloadRequiredError for empty string body', () => {
    expect(() => validateAndParse('')).toThrow(PayloadRequiredError);
  });

  test('throws PayloadRequiredError for whitespace-only body', () => {
    expect(() => validateAndParse('   \t\n  ')).toThrow(PayloadRequiredError);
  });

  test('PayloadRequiredError has correct errorCode', () => {
    try {
      validateAndParse('');
    } catch (err) {
      expect(err.errorCode).toBe('PAYLOAD_REQUIRED');
      expect(err.statusCode).toBe(400);
    }
  });

  // ── INVALID_JSON ────────────────────────────────────────────────────────────

  test('throws InvalidJsonError for non-JSON string (Req 5.3)', () => {
    expect(() => validateAndParse('not json')).toThrow(InvalidJsonError);
  });

  test('throws InvalidJsonError for malformed JSON', () => {
    expect(() => validateAndParse('{key: value}')).toThrow(InvalidJsonError);
  });

  test('throws InvalidJsonError for truncated JSON', () => {
    expect(() => validateAndParse('{"key":')).toThrow(InvalidJsonError);
  });

  test('InvalidJsonError has correct errorCode', () => {
    try {
      validateAndParse('bad json');
    } catch (err) {
      expect(err.errorCode).toBe('INVALID_JSON');
      expect(err.statusCode).toBe(400);
    }
  });

  // ── PAYLOAD_TOO_LARGE ───────────────────────────────────────────────────────

  test('throws PayloadTooLargeError for body exceeding 1 MB', () => {
    // Generate a JSON string slightly over 1 MB
    const bigValue = 'x'.repeat(1_048_577);
    const bigBody = JSON.stringify({ data: bigValue });
    expect(() => validateAndParse(bigBody)).toThrow(PayloadTooLargeError);
  });

  test('PayloadTooLargeError has correct errorCode', () => {
    const bigBody = JSON.stringify({ data: 'x'.repeat(1_048_577) });
    try {
      validateAndParse(bigBody);
    } catch (err) {
      expect(err.errorCode).toBe('PAYLOAD_TOO_LARGE');
      expect(err.statusCode).toBe(400);
    }
  });

  test('does NOT throw for body exactly at 1 MB boundary (valid)', () => {
    // A body of exactly 1 MB should pass (limit is strictly greater than)
    const value = 'x'.repeat(1_048_576 - '{"d":"","x":""}'.length);
    const body = JSON.stringify({ d: value });
    // Should not throw — body is at or under the limit
    expect(Buffer.byteLength(body, 'utf8')).toBeLessThanOrEqual(1_048_576);
    expect(() => validateAndParse(body)).not.toThrow();
  });
});
