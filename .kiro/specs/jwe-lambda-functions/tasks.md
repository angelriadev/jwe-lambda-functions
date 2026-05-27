# Implementation Plan: jwe-lambda-functions

## Overview

Implementación de dos funciones AWS Lambda independientes (`jose-encryptor` y `jose-decryptor`) que exponen un pipeline de cifrado/descifrado JWE basado en RSA-OAEP-256 + A256GCM. El plan sigue la estructura de npm workspaces con un módulo compartido `shared/keyLoader.js`. Las pruebas combinan Jest (unitarias) y fast-check (property-based testing).

## Tasks

- [x] 1. Configurar estructura del repositorio y workspace raíz
  - [x] 1.1 Crear `package.json` raíz con configuración de npm workspaces
    - Definir `workspaces: ["packages/*"]` en el `package.json` raíz
    - Agregar scripts raíz: `test`, `test:encryptor`, `test:decryptor`, `test:shared`
    - Configurar `"type": "module"` para ESM o `"type": "commonjs"` según la librería `jose` v5+
    - _Requirements: 6.1, 6.2_
  - [x] 1.2 Crear estructura de directorios del proyecto
    - Crear `packages/jose-encryptor/src/`, `packages/jose-encryptor/tests/`
    - Crear `packages/jose-decryptor/src/`, `packages/jose-decryptor/tests/`
    - Crear `packages/shared/src/`, `packages/shared/tests/`
    - Crear `scripts/` y `dist/`
    - _Requirements: 6.1, 6.2_
  - [x] 1.3 Crear `package.json` para cada paquete
    - `packages/jose-encryptor/package.json`: dependencias `jose`, `@aws-sdk/client-secrets-manager`; devDependencies `jest`, `fast-check`
    - `packages/jose-decryptor/package.json`: mismas dependencias
    - `packages/shared/package.json`: dependencias `jose`, `@aws-sdk/client-secrets-manager`; devDependencies `jest`
    - Configurar Jest con `coverageThreshold: { global: { branches: 80 } }` en cada `package.json`
    - _Requirements: 5.9_

- [x] 2. Implementar módulo compartido `shared/keyLoader.js`
  - [x] 2.1 Implementar `packages/shared/src/keyLoader.js`
    - Exportar `getPublicKey()`: lee `PUBLIC_KEY_PEM` o llama a Secrets Manager con `PUBLIC_KEY_SECRET_NAME`; importa con `jose.importSPKI`
    - Exportar `getPrivateKey()`: lee `PRIVATE_KEY_PEM` o llama a Secrets Manager con `PRIVATE_KEY_SECRET_NAME`; importa con `jose.importPKCS8`
    - Implementar caché en memoria (variable de módulo) para warm starts
    - Lanzar `KeyConfigurationError` si la llave está ausente, malformada o el Key_Store es inaccesible
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7_
  - [ ] 2.2 Escribir pruebas unitarias para `keyLoader.js`
    - Mockear `@aws-sdk/client-secrets-manager`
    - Test: carga llave pública desde variable de entorno `PUBLIC_KEY_PEM`
    - Test: carga llave pública desde Secrets Manager cuando `PUBLIC_KEY_PEM` no está definida
    - Test: carga llave privada desde variable de entorno `PRIVATE_KEY_PEM`
    - Test: carga llave privada desde Secrets Manager cuando `PRIVATE_KEY_PEM` no está definida
    - Test: lanza `KeyConfigurationError` cuando Secrets Manager falla (Req 1.4, 1.5)
    - Test: lanza `KeyConfigurationError` cuando el PEM es malformado (Req 1.7)
    - Test: retorna la llave cacheada en la segunda llamada (warm start)
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.7_

- [x] 3. Implementar jerarquía de errores compartida
  - [x] 3.1 Crear `packages/shared/src/errors.js`
    - Definir clase base `AppError` con campos `statusCode`, `errorCode`, `message`
    - Definir `ValidationError` (HTTP 400) con subclases: `PayloadRequiredError`, `InvalidJsonError`, `PayloadTooLargeError`, `TokenRequiredError`, `InvalidJweFormatError`
    - Definir `KeyConfigurationError` (HTTP 500, código `KEY_CONFIG_ERROR`)
    - Definir `DecryptionError` (HTTP 422, código `DECRYPTION_FAILED`)
    - Exportar función `buildErrorResponse(err)` que mapea tipos de error a respuestas Lambda
    - _Requirements: 2.4, 2.5, 2.6, 2.7, 2.8, 3.2, 3.3, 3.4, 3.5_

- [x] 4. Implementar Lambda `jose-encryptor`
  - [x] 4.1 Implementar `packages/jose-encryptor/src/validator.js`
    - Exportar `validateAndParse(rawBody)`: retorna el payload parseado o lanza el error correspondiente
    - Lanzar `PayloadRequiredError` si `rawBody` es nulo, vacío o solo espacios en blanco
    - Lanzar `InvalidJsonError` si `rawBody` no es JSON válido
    - Lanzar `PayloadTooLargeError` si `rawBody` supera 1 048 576 bytes
    - _Requirements: 2.4, 2.5, 2.6_
  - [x] 4.2 Implementar `packages/jose-encryptor/src/crypto.js`
    - Exportar `encrypt(payload, publicKey)`: serializa payload a `Uint8Array`, cifra con `CompactEncrypt` usando `alg: 'RSA-OAEP-256'` y `enc: 'A256GCM'`, retorna el token JWE string
    - _Requirements: 2.1, 2.3, 2.9_
  - [x] 4.3 Implementar `packages/jose-encryptor/src/handler.js`
    - Exportar `handler(event)`: normaliza `event.body` vs invocación directa, llama a `validateAndParse`, carga llave pública con `getPublicKey()`, llama a `encrypt`, retorna respuesta 200 con `{ token }`
    - Capturar todos los errores con `try/catch` y delegar a `buildErrorResponse`
    - Loguear errores con `console.error` incluyendo `context.awsRequestId` (sin exponer stack en respuesta)
    - _Requirements: 2.1, 2.2, 2.7, 2.8, 1.4_

- [x] 5. Checkpoint — Encryptor funcional
  - Asegurarse de que todos los tests del encryptor pasan. Consultar al usuario si hay dudas.

- [x] 6. Implementar Lambda `jose-decryptor`
  - [x] 6.1 Implementar `packages/jose-decryptor/src/validator.js`
    - Exportar `validateToken(rawBody)`: retorna el token JWE string o lanza el error correspondiente
    - Lanzar `TokenRequiredError` si `rawBody` es nulo o vacío
    - Lanzar `InvalidJweFormatError` si el token no tiene exactamente 5 segmentos separados por `.`
    - _Requirements: 3.2, 3.3_
  - [x] 6.2 Implementar `packages/jose-decryptor/src/crypto.js`
    - Exportar `decrypt(token, privateKey)`: llama a `compactDecrypt(token, privateKey)`, parsea el plaintext como JSON, retorna el objeto
    - Capturar errores de `jose` (`JWEDecryptionFailed`, `JWEInvalid`, etc.) y relanzar como `DecryptionError`
    - _Requirements: 3.1, 3.4_
  - [x] 6.3 Implementar `packages/jose-decryptor/src/handler.js`
    - Exportar `handler(event)`: normaliza `event.body`, llama a `validateToken`, carga llave privada con `getPrivateKey()`, llama a `decrypt`, retorna respuesta 200 con el payload
    - Capturar todos los errores con `try/catch` y delegar a `buildErrorResponse`
    - Loguear errores con `console.error` incluyendo `context.awsRequestId`
    - _Requirements: 3.1, 3.5, 1.5_

- [x] 7. Pruebas unitarias del Encryptor
  - [x] 7.1 Escribir `packages/jose-encryptor/tests/validator.test.js`
    - Mockear dependencias externas; no se requiere llave RSA real
    - Test: body vacío → HTTP 400 con código `PAYLOAD_REQUIRED` (Req 5.2)
    - Test: body solo espacios → HTTP 400 con código `PAYLOAD_REQUIRED`
    - Test: body JSON inválido → HTTP 400 con código `INVALID_JSON` (Req 5.3)
    - Test: body > 1 MB → HTTP 400 con código `PAYLOAD_TOO_LARGE`
    - Test: body JSON válido → retorna objeto parseado
    - _Requirements: 2.4, 2.5, 2.6, 5.2, 5.3_
  - [x] 7.2 Escribir `packages/jose-encryptor/tests/crypto.test.js`
    - Generar par RSA real en `beforeAll` con `jose.generateKeyPair('RSA-OAEP-256', { modulusLength: 2048 })`
    - Test: `encrypt` retorna string con exactamente 5 segmentos separados por `.` (Req 5.1)
    - Test: el header decodificado del token contiene `alg: 'RSA-OAEP-256'` y `enc: 'A256GCM'`
    - Test: cifrar el mismo payload dos veces produce tokens distintos (no-determinismo)
    - _Requirements: 2.1, 2.3, 2.9, 5.1_
  - [x] 7.3 Escribir `packages/jose-encryptor/tests/handler.test.js`
    - Mockear `shared/keyLoader.js` para retornar llaves RSA pre-generadas
    - Test: payload válido → HTTP 200 con campo `token` (Req 5.1)
    - Test: Key_Store inaccesible → HTTP 500 con código `KEY_CONFIG_ERROR` (Req 5.11)
    - Test: llave malformada → HTTP 500 con código `KEY_CONFIG_ERROR` (Req 5.12)
    - Test: invocación directa (sin `event.body`) → normaliza correctamente
    - _Requirements: 2.2, 2.7, 2.8, 1.4, 5.11, 5.12_

- [x] 8. Pruebas unitarias del Decryptor
  - [x] 8.1 Escribir `packages/jose-decryptor/tests/validator.test.js`
    - Test: body vacío → HTTP 400 con código `TOKEN_REQUIRED` (Req 5.5)
    - Test: token con 4 segmentos → HTTP 400 con código `INVALID_JWE_FORMAT` (Req 5.6)
    - Test: token con 6 segmentos → HTTP 400 con código `INVALID_JWE_FORMAT`
    - Test: token con 5 segmentos → retorna el token string
    - _Requirements: 3.2, 3.3, 5.5, 5.6_
  - [x] 8.2 Escribir `packages/jose-decryptor/tests/crypto.test.js`
    - Generar par RSA real en `beforeAll`
    - Test: descifrar un token válido retorna el payload original (Req 5.4)
    - Test: token cifrado con llave diferente → lanza `DecryptionError` (Req 5.7)
    - Test: token con ciphertext corrupto → lanza `DecryptionError`
    - _Requirements: 3.1, 3.4, 5.4, 5.7_
  - [x] 8.3 Escribir `packages/jose-decryptor/tests/handler.test.js`
    - Mockear `shared/keyLoader.js`
    - Test: token válido → HTTP 200 con payload original (Req 5.4)
    - Test: Key_Store inaccesible → HTTP 500 con código `KEY_CONFIG_ERROR` (Req 5.11)
    - Test: llave privada malformada → HTTP 500 con código `KEY_CONFIG_ERROR` (Req 5.12)
    - Test: token cifrado con llave diferente → HTTP 422 con código `DECRYPTION_FAILED` (Req 5.7)
    - _Requirements: 3.1, 3.5, 1.5, 5.11, 5.12_

- [x] 9. Checkpoint — Decryptor funcional
  - Asegurarse de que todos los tests del decryptor pasan. Consultar al usuario si hay dudas.

- [x] 10. Pruebas de propiedades (property-based testing)
  - [x] 10.1 Escribir `packages/jose-encryptor/tests/roundtrip.property.test.js`
    - Generar par RSA real en `beforeAll`; mockear `keyLoader` para usar esas llaves
    - **Property 1: Round-trip preserves payload** — `fc.jsonValue()` → cifrar con handler del Encryptor, descifrar con handler del Decryptor, verificar igualdad profunda
    - **Validates: Requirements 4.1, 4.2, 3.1**
    - **Property 2: Encryptor output is well-formed JWE** — `fc.jsonValue()` → verificar que `statusCode` es 200 y `token` tiene 5 segmentos con header `alg/enc` correcto
    - **Validates: Requirements 2.1, 2.2, 2.3**
    - **Property 3: Whitespace-only body rejected** — `fc.stringOf(fc.constantFrom(' ', '\t', '\n', '\r'), { minLength: 1 })` → verificar HTTP 400 y código `PAYLOAD_REQUIRED`
    - **Validates: Requirements 2.4**
    - **Property 4: Invalid JSON body rejected** — `fc.string()` filtrado para excluir JSON válido → verificar HTTP 400 y código `INVALID_JSON`
    - **Validates: Requirements 2.5**
    - **Property 9: Encryption is non-deterministic** — `fc.jsonValue()` → cifrar dos veces, verificar tokens distintos y que ambos descifran al original
    - **Validates: Requirements 2.9, 4.3**
    - Configurar `numRuns: 100` en todos los `fc.assert`
    - _Requirements: 4.1, 4.2, 4.3, 2.1, 2.2, 2.3, 2.4, 2.5, 2.9, 5.8_
  - [x] 10.2 Escribir `packages/jose-decryptor/tests/decryptor.property.test.js`
    - Generar par RSA real y un par RSA alternativo en `beforeAll`; mockear `keyLoader`
    - **Property 5: Malformed key causes 500 in Encryptor** — `fc.string()` como PEM falso → verificar HTTP 500 y código `KEY_CONFIG_ERROR`
    - **Validates: Requirements 1.7, 2.7, 2.8**
    - **Property 6: Malformed key causes 500 in Decryptor** — `fc.string()` como PEM falso → verificar HTTP 500 y código `KEY_CONFIG_ERROR`
    - **Validates: Requirements 1.7, 3.5**
    - **Property 7: Malformed JWE token rejected** — `fc.string()` filtrado para excluir strings con exactamente 5 segmentos → verificar HTTP 400 y código `INVALID_JWE_FORMAT`
    - **Validates: Requirements 3.3**
    - **Property 8: Wrong-key JWE causes 422** — generar JWE con par alternativo → verificar HTTP 422 y código `DECRYPTION_FAILED`
    - **Validates: Requirements 3.4**
    - Configurar `numRuns: 100` en todos los `fc.assert`
    - _Requirements: 1.7, 2.7, 2.8, 3.3, 3.4, 3.5_

- [x] 11. Script de generación de llaves RSA
  - [x] 11.1 Implementar `scripts/generate-keys.js`
    - Generar par RSA-2048 con `jose.generateKeyPair('RSA-OAEP-256', { modulusLength: 2048 })`
    - Exportar llave pública como PEM con `jose.exportSPKI`
    - Exportar llave privada como PEM con `jose.exportPKCS8`
    - Subir ambos PEM a AWS Secrets Manager: `/jwe-lambda/public-key` y `/jwe-lambda/private-key`
    - Imprimir confirmación con los ARNs de los secretos creados (sin imprimir los PEM)
    - _Requirements: 1.1, 1.6, 6.5_

- [x] 12. READMEs de cada Lambda
  - [x] 12.1 Escribir `packages/jose-encryptor/README.md`
    - Describir el formato de entrada `Lambda_Event` con ejemplo JSON (Req 7.1)
    - Describir el formato de salida `Lambda_Response` con ejemplo de token JWE (Req 7.2)
    - Incluir instrucciones para ejecutar tests localmente: prerrequisitos, `npm install`, `npm test` (Req 7.3)
    - Incluir placeholder para imagen de invocación exitosa mostrando input JSON y output JWE (Req 7.7)
    - _Requirements: 7.1, 7.2, 7.3, 7.7_
  - [x] 12.2 Escribir `packages/jose-decryptor/README.md`
    - Describir el formato de entrada `Lambda_Event` con ejemplo de token JWE (Req 7.4)
    - Describir el formato de salida `Lambda_Response` con ejemplo de payload JSON (Req 7.5)
    - Incluir instrucciones para ejecutar tests localmente: prerrequisitos, `npm install`, `npm test` (Req 7.6)
    - Incluir placeholder para imagen de invocación exitosa mostrando input JWE y output JSON (Req 7.8)
    - _Requirements: 7.4, 7.5, 7.6, 7.8_

- [x] 13. Checkpoint final — Todos los tests pasan
  - Ejecutar `npm test` desde la raíz del workspace y verificar que todos los tests pasan con ≥ 80% de cobertura de ramas. Consultar al usuario si hay dudas.

- [x] 14. Empaquetado y despliegue en AWS
  - [x] 14.1 Crear script de empaquetado `scripts/package.sh`
    - Para `jose-encryptor`: `npm ci --omit=dev` en el directorio del paquete, luego `zip -r ../../dist/jose-encryptor.zip src/ node_modules/`
    - Para `jose-decryptor`: mismo proceso, generando `dist/jose-decryptor.zip`
    - _Requirements: 6.1, 6.2_
  - [x] 14.2 Crear documentos de política IAM para los roles de Lambda
    - Crear `infra/encryptor-policy.json`: permiso `secretsmanager:GetSecretValue` restringido al ARN del secreto `/jwe-lambda/public-key`
    - Crear `infra/decryptor-policy.json`: permiso `secretsmanager:GetSecretValue` restringido al ARN del secreto `/jwe-lambda/private-key`
    - _Requirements: 6.5_
  - [x] 14.3 Crear script de despliegue `scripts/deploy.sh` con comandos AWS CLI
    - Crear roles IAM `encryptor-role` y `decryptor-role` con las políticas del paso anterior
    - Desplegar `jose-encryptor`: runtime `nodejs20.x`, handler `src/handler.handler`, timeout 10s, memoria 256 MB, arquitectura `arm64`, variable de entorno `PUBLIC_KEY_SECRET_NAME=/jwe-lambda/public-key`
    - Desplegar `jose-decryptor`: misma configuración, variable de entorno `PRIVATE_KEY_SECRET_NAME=/jwe-lambda/private-key`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_

## Notes

- Las tareas marcadas con `*` son opcionales y pueden omitirse para un MVP más rápido; sin embargo, son necesarias para cumplir el requisito de cobertura ≥ 80% (Req 5.9).
- Cada tarea referencia los requerimientos específicos para trazabilidad completa.
- Los checkpoints (tareas 5, 9, 13) garantizan validación incremental antes de avanzar a la siguiente fase.
- Las pruebas de propiedades usan `fast-check` v3.x con `numRuns: 100` mínimo por propiedad.
- El módulo `shared/errors.js` debe implementarse antes que los validators y handlers (tarea 3 antes que 4 y 6).
- Las llaves RSA de test se generan en `beforeAll` con `jose.generateKeyPair` y nunca se hardcodean.
- El script `generate-keys.js` (tarea 11) debe ejecutarse una sola vez antes del despliegue inicial.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3"] },
    { "id": 2, "tasks": ["3.1"] },
    { "id": 3, "tasks": ["2.1"] },
    { "id": 4, "tasks": ["2.2", "4.1", "6.1"] },
    { "id": 5, "tasks": ["4.2", "6.2"] },
    { "id": 6, "tasks": ["4.3", "6.3"] },
    { "id": 7, "tasks": ["7.1", "7.2", "8.1", "8.2"] },
    { "id": 8, "tasks": ["7.3", "8.3"] },
    { "id": 9, "tasks": ["10.1", "10.2"] },
    { "id": 10, "tasks": ["11.1", "12.1", "12.2"] },
    { "id": 11, "tasks": ["14.1", "14.2"] },
    { "id": 12, "tasks": ["14.3"] }
  ]
}
```
