# jose-decryptor

AWS Lambda function that decrypts a **JWE (JSON Web Encryption)** token and returns the original JSON payload using `RSA-OAEP-256` + `A256GCM`.

---

## Overview

| Property | Value |
|---|---|
| Runtime | Node.js 20.x |
| Architecture | arm64 (Graviton2) |
| Key algorithm | RSA-OAEP-256 |
| Content encryption | A256GCM |
| Input format | JWE Compact Serialization |

---

## Input format

The function accepts two invocation styles:

### API Gateway (HTTP POST)

```json
{
  "body": "{\"token\": \"eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0.abc123...xyz.iv.ciphertext.tag\"}"
}
```

### Direct Lambda invocation

```json
{
  "token": "eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0.abc123...xyz.iv.ciphertext.tag"
}
```

The `token` must be a valid **JWE Compact Serialization** string (5 dot-separated Base64URL segments) produced by `jose-encryptor` using the matching RSA key pair.

---

## Output format

### Success (HTTP 200)

```json
{
  "statusCode": 200,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"userId\": 123, \"name\": \"Alice\", \"role\": \"admin\"}"
}
```

The `body` contains the original JSON payload that was encrypted.

### Error responses

| Condition | HTTP Status | Error Code |
|---|---|---|
| Missing or empty token | 400 | `TOKEN_REQUIRED` |
| Token not in JWE format (≠ 5 segments) | 400 | `INVALID_JWE_FORMAT` |
| Decryption failed (wrong key, corrupted) | 422 | `DECRYPTION_FAILED` |
| Key unavailable / malformed | 500 | `KEY_CONFIG_ERROR` |
| Unexpected error | 500 | `INTERNAL_ERROR` |

Error response body:

```json
{
  "error": "DECRYPTION_FAILED",
  "message": "Decryption failed: the token could not be decrypted with the available key"
}
```

---

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `PRIVATE_KEY_PEM` | Dev/Test | RSA private key in PKCS8/PEM format |
| `PRIVATE_KEY_SECRET_NAME` | Production | AWS Secrets Manager secret name for the private key |
| `AWS_REGION` | Production | AWS region (default: `us-east-1`) |

In production, set `PRIVATE_KEY_SECRET_NAME=/jwe-lambda/private-key`. In development/test, set `PRIVATE_KEY_PEM` directly.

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
cd packages/jose-decryptor
npm install
```

### Run tests

```bash
# From this package directory
npm test

# With coverage report
npm test -- --coverage

# From the repository root (all packages)
npm run test:decryptor
```

### Expected output

```
PASS tests/validator.test.js
PASS tests/crypto.test.js
PASS tests/handler.test.js
PASS tests/decryptor.property.test.js

Test Suites: 4 passed, 4 total
Tests:       XX passed, XX total
Coverage:    Branches: ≥80%
```

---

## Invocation example

### AWS CLI — direct invocation

```bash
# First, get a JWE token from jose-encryptor
aws lambda invoke \
  --function-name jose-encryptor \
  --payload '{"userId": 123, "name": "Alice"}' \
  --cli-binary-format raw-in-base64-out \
  encrypt-response.json

TOKEN=$(cat encrypt-response.json | node -e "const d=require('fs').readFileSync('/dev/stdin','utf8'); console.log(JSON.parse(JSON.parse(d).body).token)")

# Then decrypt it
aws lambda invoke \
  --function-name jose-decryptor \
  --payload "{\"token\": \"$TOKEN\"}" \
  --cli-binary-format raw-in-base64-out \
  decrypt-response.json

cat decrypt-response.json
```

Expected response:

```json
{
  "statusCode": 200,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"userId\":123,\"name\":\"Alice\"}"
}
```

---

## Demo screenshots

### Decryption invocation

The following screenshot shows a successful decryption invocation via the AWS Lambda console:

> **Input JWE token:**
> ```
> eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0.[encrypted_key].[iv].[ciphertext].[tag]
> ```
>
> **Output payload:**
> ```json
> { "userId": 123, "name": "Alice", "role": "admin" }
> ```

![jose-decryptor invocation screenshot](docs/decryptor-demo.png)

> 📸 *Replace `docs/decryptor-demo.png` with an actual screenshot after deploying to AWS.*

---

## Project structure

```
packages/jose-decryptor/
├── src/
│   ├── handler.js      # Lambda entry point
│   ├── validator.js    # Input validation
│   └── crypto.js       # JWE decryption logic
├── tests/
│   ├── validator.test.js
│   ├── crypto.test.js
│   ├── handler.test.js
│   └── decryptor.property.test.js
├── package.json
└── README.md
```
