#!/usr/bin/env bash
# deploy.sh — Deploys both Lambda functions to AWS.
#
# Prerequisites:
#   1. AWS CLI configured with appropriate credentials
#   2. Run `bash scripts/package.sh` first to create the ZIP files
#   3. Run `node scripts/generate-keys.js` to upload RSA keys to Secrets Manager
#
# Usage:
#   ACCOUNT_ID=123456789012 REGION=us-east-1 bash scripts/deploy.sh
#
# Optional environment variables:
#   ACCOUNT_ID   - AWS account ID (required)
#   REGION       - AWS region (default: us-east-1)
#   ACTION       - "create" or "update" (default: auto-detect)

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="$REPO_ROOT/dist"
INFRA_DIR="$REPO_ROOT/infra"

# ── Configuration ─────────────────────────────────────────────────────────────

ACCOUNT_ID="${ACCOUNT_ID:?ERROR: ACCOUNT_ID environment variable is required}"
REGION="${REGION:-us-east-1}"

ENCRYPTOR_FUNCTION="jose-encryptor"
DECRYPTOR_FUNCTION="jose-decryptor"
ENCRYPTOR_ROLE="encryptor-role"
DECRYPTOR_ROLE="decryptor-role"
ENCRYPTOR_ROLE_ARN="arn:aws:iam::${ACCOUNT_ID}:role/${ENCRYPTOR_ROLE}"
DECRYPTOR_ROLE_ARN="arn:aws:iam::${ACCOUNT_ID}:role/${DECRYPTOR_ROLE}"

PUBLIC_KEY_SECRET_NAME="/jwe-lambda/public-key"
PRIVATE_KEY_SECRET_NAME="/jwe-lambda/private-key"

echo "🚀 Deploying JWE Lambda functions to AWS"
echo "   Account: ${ACCOUNT_ID}"
echo "   Region:  ${REGION}"
echo ""

# ── Step 1: Create IAM roles ──────────────────────────────────────────────────

echo "🔐 Creating IAM roles..."

# Encryptor role
if aws iam get-role --role-name "${ENCRYPTOR_ROLE}" --region "${REGION}" &>/dev/null; then
  echo "   ℹ️  Role ${ENCRYPTOR_ROLE} already exists — skipping creation."
else
  aws iam create-role \
    --role-name "${ENCRYPTOR_ROLE}" \
    --assume-role-policy-document "file://${INFRA_DIR}/lambda-trust-policy.json" \
    --region "${REGION}" \
    --output text --query 'Role.Arn'
  echo "   ✅ Created role: ${ENCRYPTOR_ROLE}"
fi

aws iam put-role-policy \
  --role-name "${ENCRYPTOR_ROLE}" \
  --policy-name "encryptor-secrets-policy" \
  --policy-document "file://${INFRA_DIR}/encryptor-policy.json" \
  --region "${REGION}"

# Attach basic Lambda execution policy
aws iam attach-role-policy \
  --role-name "${ENCRYPTOR_ROLE}" \
  --policy-arn "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole" \
  --region "${REGION}" 2>/dev/null || true

# Decryptor role
if aws iam get-role --role-name "${DECRYPTOR_ROLE}" --region "${REGION}" &>/dev/null; then
  echo "   ℹ️  Role ${DECRYPTOR_ROLE} already exists — skipping creation."
else
  aws iam create-role \
    --role-name "${DECRYPTOR_ROLE}" \
    --assume-role-policy-document "file://${INFRA_DIR}/lambda-trust-policy.json" \
    --region "${REGION}" \
    --output text --query 'Role.Arn'
  echo "   ✅ Created role: ${DECRYPTOR_ROLE}"
fi

aws iam put-role-policy \
  --role-name "${DECRYPTOR_ROLE}" \
  --policy-name "decryptor-secrets-policy" \
  --policy-document "file://${INFRA_DIR}/decryptor-policy.json" \
  --region "${REGION}"

aws iam attach-role-policy \
  --role-name "${DECRYPTOR_ROLE}" \
  --policy-arn "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole" \
  --region "${REGION}" 2>/dev/null || true

echo "   ⏳ Waiting 10s for IAM role propagation..."
sleep 10

# ── Step 2: Deploy jose-encryptor ─────────────────────────────────────────────

echo ""
echo "📤 Deploying ${ENCRYPTOR_FUNCTION}..."

if aws lambda get-function --function-name "${ENCRYPTOR_FUNCTION}" --region "${REGION}" &>/dev/null; then
  # Update existing function
  aws lambda update-function-code \
    --function-name "${ENCRYPTOR_FUNCTION}" \
    --zip-file "fileb://${DIST_DIR}/jose-encryptor.zip" \
    --region "${REGION}" \
    --output text --query 'FunctionArn'

  aws lambda update-function-configuration \
    --function-name "${ENCRYPTOR_FUNCTION}" \
    --environment "Variables={PUBLIC_KEY_SECRET_NAME=${PUBLIC_KEY_SECRET_NAME},AWS_REGION=${REGION}}" \
    --timeout 10 \
    --memory-size 256 \
    --region "${REGION}" \
    --output text --query 'FunctionArn'

  echo "   ✅ Updated: ${ENCRYPTOR_FUNCTION}"
else
  # Create new function
  aws lambda create-function \
    --function-name "${ENCRYPTOR_FUNCTION}" \
    --runtime "nodejs20.x" \
    --handler "src/handler.handler" \
    --role "${ENCRYPTOR_ROLE_ARN}" \
    --zip-file "fileb://${DIST_DIR}/jose-encryptor.zip" \
    --environment "Variables={PUBLIC_KEY_SECRET_NAME=${PUBLIC_KEY_SECRET_NAME},AWS_REGION=${REGION}}" \
    --timeout 10 \
    --memory-size 256 \
    --architectures "arm64" \
    --region "${REGION}" \
    --output text --query 'FunctionArn'

  echo "   ✅ Created: ${ENCRYPTOR_FUNCTION}"
fi

# ── Step 3: Deploy jose-decryptor ─────────────────────────────────────────────

echo ""
echo "📤 Deploying ${DECRYPTOR_FUNCTION}..."

if aws lambda get-function --function-name "${DECRYPTOR_FUNCTION}" --region "${REGION}" &>/dev/null; then
  aws lambda update-function-code \
    --function-name "${DECRYPTOR_FUNCTION}" \
    --zip-file "fileb://${DIST_DIR}/jose-decryptor.zip" \
    --region "${REGION}" \
    --output text --query 'FunctionArn'

  aws lambda update-function-configuration \
    --function-name "${DECRYPTOR_FUNCTION}" \
    --environment "Variables={PRIVATE_KEY_SECRET_NAME=${PRIVATE_KEY_SECRET_NAME},AWS_REGION=${REGION}}" \
    --timeout 10 \
    --memory-size 256 \
    --region "${REGION}" \
    --output text --query 'FunctionArn'

  echo "   ✅ Updated: ${DECRYPTOR_FUNCTION}"
else
  aws lambda create-function \
    --function-name "${DECRYPTOR_FUNCTION}" \
    --runtime "nodejs20.x" \
    --handler "src/handler.handler" \
    --role "${DECRYPTOR_ROLE_ARN}" \
    --zip-file "fileb://${DIST_DIR}/jose-decryptor.zip" \
    --environment "Variables={PRIVATE_KEY_SECRET_NAME=${PRIVATE_KEY_SECRET_NAME},AWS_REGION=${REGION}}" \
    --timeout 10 \
    --memory-size 256 \
    --architectures "arm64" \
    --region "${REGION}" \
    --output text --query 'FunctionArn'

  echo "   ✅ Created: ${DECRYPTOR_FUNCTION}"
fi

# ── Step 4: Smoke test ────────────────────────────────────────────────────────

echo ""
echo "🧪 Running smoke test..."

ENCRYPT_RESPONSE=$(aws lambda invoke \
  --function-name "${ENCRYPTOR_FUNCTION}" \
  --payload '{"userId": 1, "test": "smoke"}' \
  --cli-binary-format raw-in-base64-out \
  --region "${REGION}" \
  /tmp/encrypt-response.json 2>&1 && cat /tmp/encrypt-response.json)

ENCRYPT_STATUS=$(echo "$ENCRYPT_RESPONSE" | node -e "const d=require('fs').readFileSync('/dev/stdin','utf8'); try { console.log(JSON.parse(d).statusCode); } catch { console.log('error'); }")

if [ "$ENCRYPT_STATUS" = "200" ]; then
  echo "   ✅ Encryptor smoke test passed (HTTP 200)"
else
  echo "   ❌ Encryptor smoke test failed: $ENCRYPT_RESPONSE"
  exit 1
fi

TOKEN=$(echo "$ENCRYPT_RESPONSE" | node -e "const d=require('fs').readFileSync('/dev/stdin','utf8'); try { console.log(JSON.parse(JSON.parse(d).body).token); } catch { console.log(''); }")

if [ -n "$TOKEN" ]; then
  DECRYPT_RESPONSE=$(aws lambda invoke \
    --function-name "${DECRYPTOR_FUNCTION}" \
    --payload "{\"token\": \"$TOKEN\"}" \
    --cli-binary-format raw-in-base64-out \
    --region "${REGION}" \
    /tmp/decrypt-response.json 2>&1 && cat /tmp/decrypt-response.json)

  DECRYPT_STATUS=$(echo "$DECRYPT_RESPONSE" | node -e "const d=require('fs').readFileSync('/dev/stdin','utf8'); try { console.log(JSON.parse(d).statusCode); } catch { console.log('error'); }")

  if [ "$DECRYPT_STATUS" = "200" ]; then
    echo "   ✅ Decryptor smoke test passed (HTTP 200)"
  else
    echo "   ❌ Decryptor smoke test failed: $DECRYPT_RESPONSE"
    exit 1
  fi
fi

echo ""
echo "🎉 Deployment complete!"
echo "   Encryptor: arn:aws:lambda:${REGION}:${ACCOUNT_ID}:function:${ENCRYPTOR_FUNCTION}"
echo "   Decryptor: arn:aws:lambda:${REGION}:${ACCOUNT_ID}:function:${DECRYPTOR_FUNCTION}"
