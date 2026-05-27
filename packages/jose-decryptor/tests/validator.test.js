'use strict';

const { validateToken } = require('../src/validator');
const {
  TokenRequiredError,
  InvalidJweFormatError,
} = require('../../shared/src/errors');

describe('validateToken', () => {
  // ── Happy path ──────────────────────────────────────────────────────────────

  test('returns the token string for a valid 5-segment JWE', () => {
    const token = 'aaa.bbb.ccc.ddd.eee';
    expect(validateToken(token)).toBe(token);
  });

  test('trims surrounding whitespace from a valid token', () => {
    const token = '  aaa.bbb.ccc.ddd.eee  ';
    expect(validateToken(token)).toBe('aaa.bbb.ccc.ddd.eee');
  });

  // ── TOKEN_REQUIRED ──────────────────────────────────────────────────────────

  test('throws TokenRequiredError for null body (Req 5.5)', () => {
    expect(() => validateToken(null)).toThrow(TokenRequiredError);
  });

  test('throws TokenRequiredError for undefined body', () => {
    expect(() => validateToken(undefined)).toThrow(TokenRequiredError);
  });

  test('TokenRequiredError has correct errorCode and statusCode', () => {
    try {
      validateToken(null);
    } catch (err) {
      expect(err.errorCode).toBe('TOKEN_REQUIRED');
      expect(err.statusCode).toBe(400);
    }
  });

  // ── INVALID_JWE_FORMAT ──────────────────────────────────────────────────────

  test('throws InvalidJweFormatError for empty string', () => {
    expect(() => validateToken('')).toThrow(InvalidJweFormatError);
  });

  test('throws InvalidJweFormatError for whitespace-only string', () => {
    expect(() => validateToken('   ')).toThrow(InvalidJweFormatError);
  });

  // ── INVALID_JWE_FORMAT ──────────────────────────────────────────────────────

  test('throws InvalidJweFormatError for token with 4 segments (Req 5.6)', () => {
    expect(() => validateToken('aaa.bbb.ccc.ddd')).toThrow(InvalidJweFormatError);
  });

  test('throws InvalidJweFormatError for token with 6 segments', () => {
    expect(() => validateToken('aaa.bbb.ccc.ddd.eee.fff')).toThrow(InvalidJweFormatError);
  });

  test('throws InvalidJweFormatError for token with 1 segment (no dots)', () => {
    expect(() => validateToken('onlyone')).toThrow(InvalidJweFormatError);
  });

  test('throws InvalidJweFormatError for token with 3 segments (JWT-like)', () => {
    expect(() => validateToken('header.payload.signature')).toThrow(InvalidJweFormatError);
  });

  test('InvalidJweFormatError has correct errorCode and statusCode', () => {
    try {
      validateToken('aaa.bbb.ccc.ddd');
    } catch (err) {
      expect(err.errorCode).toBe('INVALID_JWE_FORMAT');
      expect(err.statusCode).toBe(400);
    }
  });
});
