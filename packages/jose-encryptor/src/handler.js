'use strict';

const { validateAndParse } = require('./validator');
const { encrypt } = require('./crypto');
const { getPublicKey } = require('../../shared/src/keyLoader');
const { buildErrorResponse, buildSuccessResponse } = require('../../shared/src/errors');

/**
 * Normalizes the Lambda event body.
 * Handles both API Gateway format (event.body as string) and direct invocation format.
 * @param {object} event
 * @returns {string|null}
 */
function extractBody(event) {
  if (event.body !== undefined) {
    // API Gateway format: body is a string (possibly null)
    if (event.body === null) return null;
    return typeof event.body === 'string' ? event.body : JSON.stringify(event.body);
  }
  // Direct invocation: the event itself is the payload
  return JSON.stringify(event);
}

/**
 * AWS Lambda handler for JWE encryption.
 * Accepts a JSON payload and returns a JWE Compact Serialization token.
 * @param {object} event - Lambda event
 * @param {object} [context] - Lambda context
 * @returns {Promise<{statusCode: number, headers: object, body: string}>}
 */
async function handler(event, context) {
  const requestId = context && context.awsRequestId ? context.awsRequestId : 'local';

  try {
    // 1. Extract and validate the request body
    const rawBody = extractBody(event);
    const payload = validateAndParse(rawBody);

    // 2. Load the public key
    const publicKey = await getPublicKey();

    // 3. Encrypt the payload
    const token = await encrypt(payload, publicKey);

    // 4. Return success response
    return buildSuccessResponse(200, { token });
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
