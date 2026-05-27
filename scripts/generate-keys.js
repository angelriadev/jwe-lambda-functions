#!/usr/bin/env node
'use strict';

/**
 * generate-keys.js
 *
 * Generates an RSA-2048 key pair and uploads both keys to AWS Secrets Manager.
 * Run this script ONCE before deploying the Lambda functions.
 *
 * Usage:
 *   node scripts/generate-keys.js [--region us-east-1] [--dry-run]
 *
 * Environment variables (optional overrides):
 *   AWS_REGION                  - AWS region (default: us-east-1)
 *   PUBLIC_KEY_SECRET_NAME      - Secret name for public key  (default: /jwe-lambda/public-key)
 *   PRIVATE_KEY_SECRET_NAME     - Secret name for private key (default: /jwe-lambda/private-key)
 */

const { generateKeyPair, exportSPKI, exportPKCS8 } = require('jose');
const {
  SecretsManagerClient,
  CreateSecretCommand,
  UpdateSecretCommand,
  DescribeSecretCommand,
} = require('@aws-sdk/client-secrets-manager');

// ── Configuration ─────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const regionArg = args.indexOf('--region');
const region =
  regionArg !== -1 ? args[regionArg + 1] : process.env.AWS_REGION || 'us-east-1';

const PUBLIC_KEY_SECRET_NAME =
  process.env.PUBLIC_KEY_SECRET_NAME || '/jwe-lambda/public-key';
const PRIVATE_KEY_SECRET_NAME =
  process.env.PRIVATE_KEY_SECRET_NAME || '/jwe-lambda/private-key';

// ── Helpers ───────────────────────────────────────────────────────────────────

const client = new SecretsManagerClient({ region });

/**
 * Creates or updates a secret in AWS Secrets Manager.
 * @param {string} secretName
 * @param {string} secretValue
 * @returns {Promise<string>} ARN of the secret
 */
async function upsertSecret(secretName, secretValue) {
  // Check if secret already exists
  try {
    await client.send(new DescribeSecretCommand({ SecretId: secretName }));
    // Secret exists — update it
    const result = await client.send(
      new UpdateSecretCommand({ SecretId: secretName, SecretString: secretValue })
    );
    return result.ARN;
  } catch (err) {
    if (err.name === 'ResourceNotFoundException') {
      // Secret does not exist — create it
      const result = await client.send(
        new CreateSecretCommand({
          Name: secretName,
          SecretString: secretValue,
          Description: `RSA key for JWE Lambda functions (${secretName})`,
        })
      );
      return result.ARN;
    }
    throw err;
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🔑 Generating RSA-2048 key pair...');

  const { publicKey, privateKey } = await generateKeyPair('RSA-OAEP-256', {
    modulusLength: 2048,
  });

  const publicKeyPem = await exportSPKI(publicKey);
  const privateKeyPem = await exportPKCS8(privateKey);

  console.log('✅ Key pair generated successfully.');
  console.log(`   Public key length:  ${publicKeyPem.length} chars`);
  console.log(`   Private key length: ${privateKeyPem.length} chars`);

  if (isDryRun) {
    console.log('\n🔍 DRY RUN — keys were NOT uploaded to Secrets Manager.');
    console.log('   Remove --dry-run to upload keys.');
    console.log('\n--- PUBLIC KEY (SPKI/PEM) ---');
    console.log(publicKeyPem);
    return;
  }

  console.log(`\n📤 Uploading keys to AWS Secrets Manager (region: ${region})...`);

  const publicKeyArn = await upsertSecret(PUBLIC_KEY_SECRET_NAME, publicKeyPem);
  console.log(`✅ Public key stored:  ${PUBLIC_KEY_SECRET_NAME}`);
  console.log(`   ARN: ${publicKeyArn}`);

  const privateKeyArn = await upsertSecret(PRIVATE_KEY_SECRET_NAME, privateKeyPem);
  console.log(`✅ Private key stored: ${PRIVATE_KEY_SECRET_NAME}`);
  console.log(`   ARN: ${privateKeyArn}`);

  console.log('\n🎉 Done! Configure your Lambda functions with:');
  console.log(`   jose-encryptor: PUBLIC_KEY_SECRET_NAME=${PUBLIC_KEY_SECRET_NAME}`);
  console.log(`   jose-decryptor: PRIVATE_KEY_SECRET_NAME=${PRIVATE_KEY_SECRET_NAME}`);
}

main().catch((err) => {
  console.error('❌ Error generating or uploading keys:', err.message);
  process.exit(1);
});
