# jose-encryptor

AWS Lambda que recibe un payload JSON y retorna un token **JWE (JSON Web Encryption)** en formato Compact Serialization, usando cifrado asimétrico RSA-OAEP-256 + AES-256-GCM.

---

## Arquitectura

```
Caller
  │
  ▼
handler.js          ← entry point Lambda
  │
  ├── validator.js  ← valida y parsea el body (tamaño, JSON)
  ├── keyLoader.js  ← carga la llave pública desde env var o Secrets Manager
  └── crypto.js     ← cifra con CompactEncrypt (jose)
```

**Algoritmos:**

| Rol | Algoritmo |
|---|---|
| Cifrado de llave (CEK) | `RSA-OAEP-256` |
| Cifrado de contenido | `A256GCM` |
| Formato de salida | JWE Compact Serialization |

Cada invocación genera un CEK de 256 bits único — dos cifrados del mismo payload producen tokens distintos.

---

## Dependencias

| Paquete | Versión | Uso |
|---|---|---|
| `jose` | ^5.9.6 | Cifrado JWE (`CompactEncrypt`) |
| `@aws-sdk/client-secrets-manager` | ^3.699.0 | Carga de llave pública en producción |

**Dev:**

| Paquete | Versión | Uso |
|---|---|---|
| `jest` | ^29.7.0 | Tests unitarios |
| `fast-check` | ^3.23.2 | Property-based testing |

---

## Variables de entorno

| Variable | Entorno | Descripción |
|---|---|---|
| `PUBLIC_KEY_PEM` | Dev / Test | Llave pública RSA en formato SPKI/PEM |
| `PUBLIC_KEY_SECRET_NAME` | Producción | Nombre del secreto en AWS Secrets Manager |
| `AWS_REGION` | Producción | Región AWS (default: `us-east-1`) |

En producción se configura `PUBLIC_KEY_SECRET_NAME=/jwe-lambda/public-key`. En desarrollo se usa `PUBLIC_KEY_PEM` directamente.

---

## Formato de entrada

### API Gateway (HTTP POST)

```json
{
  "body": "{\"userId\": 123, \"name\": \"Alice\", \"role\": \"admin\"}"
}
```

### Invocación directa

```json
{
  "userId": 123,
  "name": "Alice",
  "role": "admin"
}
```

El payload puede ser cualquier objeto JSON válido. Tamaño máximo: **1 MB**.

---

## Formato de salida

### Éxito — HTTP 200

```json
{
  "statusCode": 200,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"token\": \"eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0.abc...xyz.iv.ciphertext.tag\"}"
}
```

El campo `token` contiene el JWE en Compact Serialization: 5 segmentos Base64URL separados por `.`:

```
HEADER . ENCRYPTED_KEY . IV . CIPHERTEXT . TAG
```

### Errores

| Condición | HTTP | Código |
|---|---|---|
| Body ausente, vacío o solo espacios | 400 | `PAYLOAD_REQUIRED` |
| Body no es JSON válido | 400 | `INVALID_JSON` |
| Body supera 1 MB | 400 | `PAYLOAD_TOO_LARGE` |
| Llave pública no disponible o malformada | 500 | `KEY_CONFIG_ERROR` |
| Error inesperado | 500 | `INTERNAL_ERROR` |

```json
{
  "statusCode": 400,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"error\": \"INVALID_JSON\", \"message\": \"Request body is not valid JSON\"}"
}
```

---

## Ejecutar tests localmente

### Prerrequisitos

- Node.js >= 20.0.0
- npm >= 9.0.0

### Instalar dependencias

```bash
# Desde la raíz del repositorio
npm install

# O desde este directorio
cd packages/jose-encryptor
npm install
```

### Ejecutar tests

```bash
# Tests con cobertura (desde este directorio)
npm test

# Solo tests, sin cobertura
npx jest --no-coverage

# Modo watch
npm run test:watch

# Desde la raíz del repositorio
npm run test:encryptor
```

### Resultado esperado

```
PASS tests/validator.test.js
PASS tests/crypto.test.js
PASS tests/handler.test.js
PASS tests/roundtrip.property.test.js

Test Suites: 4 passed, 4 total
Tests:       XX passed, XX total
Branches:    ≥ 80%
```

---

## Estructura del paquete

```
packages/jose-encryptor/
├── src/
│   ├── handler.js      # Entry point Lambda — normaliza evento, orquesta flujo
│   ├── validator.js    # Valida body: presencia, tamaño (≤1 MB), JSON válido
│   └── crypto.js       # Cifra payload con CompactEncrypt (RSA-OAEP-256 + A256GCM)
├── tests/
│   ├── validator.test.js              # Tests unitarios del validador
│   ├── crypto.test.js                 # Tests unitarios del módulo de cifrado
│   ├── handler.test.js                # Tests del handler con mocks
│   └── roundtrip.property.test.js    # Property-based tests (fast-check)
├── package.json
└── README.md
```

---

## Evidencia de funcionamiento

### Invocación de cifrado — AWS Lambda Console

> **Input (payload JSON):**
> ```json
> { "userId": 123, "name": "Alice", "role": "admin" }
> ```
>
> **Output (JWE token):**
> ```
> eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0
> .[encrypted_key]
> .[iv]
> .[ciphertext]
> .[tag]
> ```

![Invocación exitosa de jose-encryptor](../../docs/jose-encryptor.png)

## Evidencia de tests unitarios

![Resultado exitoso de npm test](../../docs/test.png)


---

## Despliegue

El despliegue se realiza con AWS SAM usando `template.yaml` en la raíz del repositorio:

```bash
# Empaquetar
bash scripts/package.sh

# Desplegar (requiere AWS CLI configurado)
ACCOUNT_ID=<tu-account-id> REGION=us-east-1 bash scripts/deploy.sh
```

**Configuración Lambda:**

| Parámetro | Valor |
|---|---|
| Runtime | `nodejs20.x` |
| Handler | `src/handler.handler` |
| Memory | 128 MB |
| Timeout | 10 s |
| Arquitectura | arm64 (Graviton2) |
