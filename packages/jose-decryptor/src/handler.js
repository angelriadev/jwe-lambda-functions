'use strict';

const { validateToken } = require('./validator');
const { decrypt } = require('./crypto');
const { getPrivateKey } = require('../../shared/src/keyLoader');
const { buildErrorResponse, buildSuccessResponse } = require('../../shared/src/errors');

/**
 * Normalizes the Lambda event body.
 * Handles both API Gateway format (event.body as string) and direct invocation format.
 * For the decryptor, the body should contain a JSON object with a "token" field,
 * OR the raw JWE token string directly.
 * @param {object} event
 * @returns {string|null}
 */
function extractToken(event) {
  let rawBody;

  if (event.body !== undefined) {
    // API Gateway format
    if (event.body === null) return null;
    rawBody = typeof event.body === 'string' ? event.body : JSON.stringify(event.body);
  } else if (event.token !== undefined) {
    // Direct invocation with { token: "..." }
    return typeof event.token === 'string' ? event.token : null;
  } else {
    rawBody = JSON.stringify(event);
  }

  // Try to parse as JSON and extract the token field
  if (rawBody) {
    try {
      const parsed = JSON.parse(rawBody);
      if (parsed && typeof parsed.token === 'string') {
        return parsed.token;
      }
    } catch {
      // Not JSON — treat rawBody as the token string directly
    }
    return rawBody;
  }

  return null;
}

/**
 * AWS Lambda handler for JWE decryption.
 * Accepts a JWE token and returns the decrypted JSON payload.
 * @param {object} event - Lambda event
 * @param {object} [context] - Lambda context
 * @returns {Promise<{statusCode: number, headers: object, body: string}>}
 */
async function handler(event, context) {
  const requestId = context && context.awsRequestId ? context.awsRequestId : 'local';

  try {
    // 1. Extract and validate the JWE token
    const rawToken = extractToken(event);
    const token = validateToken(rawToken);

    // 2. Load the private key
    const privateKey = await getPrivateKey();

    // 3. Decrypt the token
    const payload = await decrypt(token, privateKey);

    // 4. Return success response
    return buildSuccessResponse(200, payload);
  } catch (err) {
    console.error(JSON.stringify({
      requestId,
      errorType: err.constructor.name,
      errorCode: err.errorCode || 'UNKNOWN',
      message: err.message,
      stack: err.stack,
    }));
    return buildErrorResponse(err);
  }
}

module.exports = { handler };
