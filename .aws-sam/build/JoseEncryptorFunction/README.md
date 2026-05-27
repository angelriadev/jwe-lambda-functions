# jose-encryptor

AWS Lambda function that encrypts a JSON payload and returns a **JWE (JSON Web Encryption)** token using `RSA-OAEP-256` + `A256GCM`.

---

## Overview

| Property | Value |
|---|---|
| Runtime | Node.js 20.x |
| Architecture | arm64 (Graviton2) |
| Key algorithm | RSA-OAEP-256 |
| Content encryption | A256GCM |
| Output format | JWE Compact Serialization |

---

## Input format

The function accepts two invocation styles:

### API Gateway (HTTP POST)

```json
{
  "body": "{\"userId\": 123, \"name\": \"Alice\", \"role\": \"admin\"}"
}
```

### Direct Lambda invocation

```json
{
  "userId": 123,
  "name": "Alice",
  "role": "admin"
}
```

The payload can be any valid JSON object. Maximum size: **1 MB**.

---

## Output format

### Success (HTTP 200)

```json
{
  "statusCode": 200,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"token\": \"eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0.abc123...xyz.iv.ciphertext.tag\"}"
}
```

The `token` field contains a **JWE Compact Serialization** string with 5 dot-separated Base64URL segments:

```
HEADER.ENCRYPTED_KEY.IV.CIPHERTEXT.TAG
```

### Error responses

| Condition | HTTP Status | Error Code |
|---|---|---|
| Missing or empty body | 400 | `PAYLOAD_REQUIRED` |
| Invalid JSON | 400 | `INVALID_JSON` |
| Payload > 1 MB | 400 | `PAYLOAD_TOO_LARGE` |
| Key unavailable / malformed | 500 | `KEY_CONFIG_ERROR` |
| Unexpected error | 500 | `INTERNAL_ERROR` |

Error response body:

```json
{
  "error": "INVALID_JSON",
  "message": "Request body is not valid JSON"
}
```

---

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `PUBLIC_KEY_PEM` | Dev/Test | RSA public key in SPKI/PEM format |
| `PUBLIC_KEY_SECRET_NAME` | Production | AWS Secrets Manager secret name for the public key |
| `AWS_REGION` | Production | AWS region (default: `us-east-1`) |

In production, set `PUBLIC_KEY_SECRET_NAME=/jwe-lambda/public-key`. In development/test, set `PUBLIC_KEY_PEM` directly.

---

## Running unit tests locally

### Prerequisites

- Node.js >= 20.0.0
- npm >= 9.0.0

### Install dependencies

```bash
# From the repository root
npm install

# Or from this package directory
cd packages/jose-encryptor
npm install
```

### Run tests

```bash
# From this package directory
npm test

# With coverage report
npm test -- --coverage

# From the repository root (all packages)
npm run test:encryptor
```

### Expected output

```
PASS tests/validator.test.js
PASS tests/crypto.test.js
PASS tests/handler.test.js
PASS tests/roundtrip.property.test.js

Test Suites: 4 passed, 4 total
Tests:       XX passed, XX total
Coverage:    Branches: ≥80%
```

---

## Invocation example

### AWS CLI — direct invocation

```bash
aws lambda invoke \
  --function-name jose-encryptor \
  --payload '{"userId": 123, "name": "Alice"}' \
  --cli-binary-format raw-in-base64-out \
  response.json

cat response.json
```

Expected response:

```json
{
  "statusCode": 200,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"token\":\"eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0...\"}"
}
```

---

## Demo screenshots

### Encryption invocation

The following screenshot shows a successful encryption invocation via the AWS Lambda console:

> **Input payload:**
> ```json
> { "userId": 123, "name": "Alice", "role": "admin" }
> ```
>
> **Output JWE token:**
> ```
> eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0.
> [encrypted_key].[iv].[ciphertext].[tag]
> ```

![jose-encryptor invocation screenshot](docs/encryptor-demo.png)

> 📸 *Replace `docs/encryptor-demo.png` with an actual screenshot after deploying to AWS.*

---

## Project structure

```
packages/jose-encryptor/
├── src/
│   ├── handler.js      # Lambda entry point
│   ├── validator.js    # Input validation
│   └── crypto.js       # JWE encryption logic
├── tests/
│   ├── validator.test.js
│   ├── crypto.test.js
│   ├── handler.test.js
│   └── roundtrip.property.test.js
├── package.json
└── README.md
```
