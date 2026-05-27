# jose-decryptor

AWS Lambda que recibe un token **JWE (JSON Web Encryption)** y retorna el payload JSON original descifrado, usando criptografía asimétrica RSA-OAEP-256 + AES-256-GCM.

---

## Arquitectura

```
Caller
  │
  ▼
handler.js          ← entry point Lambda
  │
  ├── validator.js  ← valida el token JWE (formato, presencia)
  ├── keyLoader.js  ← carga la llave privada desde env var o Secrets Manager
  └── crypto.js     ← descifra con compactDecrypt (jose)
```

**Algoritmos:**

| Rol | Algoritmo |
|---|---|
| Descifrado de llave (CEK) | `RSA-OAEP-256` |
| Descifrado de contenido | `A256GCM` |
| Formato de entrada | JWE Compact Serialization |

La llave privada nunca se expone en logs ni en respuestas. Solo el Decryptor tiene acceso a ella (principio de mínimo privilegio).

---

## Dependencias

| Paquete | Versión | Uso |
|---|---|---|
| `jose` | ^5.9.6 | Descifrado JWE (`compactDecrypt`) |
| `@aws-sdk/client-secrets-manager` | ^3.699.0 | Carga de llave privada en producción |

**Dev:**

| Paquete | Versión | Uso |
|---|---|---|
| `jest` | ^29.7.0 | Tests unitarios |
| `fast-check` | ^3.23.2 | Property-based testing |

---

## Variables de entorno

| Variable | Entorno | Descripción |
|---|---|---|
| `PRIVATE_KEY_PEM` | Dev / Test | Llave privada RSA en formato PKCS8/PEM |
| `PRIVATE_KEY_SECRET_NAME` | Producción | Nombre del secreto en AWS Secrets Manager |
| `AWS_REGION` | Producción | Región AWS (default: `us-east-1`) |

En producción se configura `PRIVATE_KEY_SECRET_NAME=/jwe-lambda/private-key`. En desarrollo se usa `PRIVATE_KEY_PEM` directamente.

---

## Formato de entrada

### API Gateway (HTTP POST)

```json
{
  "body": "{\"token\": \"eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0.abc...xyz.iv.ciphertext.tag\"}"
}
```

### Invocación directa

```json
{
  "token": "eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0.abc...xyz.iv.ciphertext.tag"
}
```

El `token` debe ser un JWE Compact Serialization válido (5 segmentos Base64URL separados por `.`) generado por `jose-encryptor` con el par de llaves RSA correspondiente.

---

## Formato de salida

### Éxito — HTTP 200

```json
{
  "statusCode": 200,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"userId\": 123, \"name\": \"Alice\", \"role\": \"admin\"}"
}
```

El `body` contiene el payload JSON original que fue cifrado.

### Errores

| Condición | HTTP | Código |
|---|---|---|
| Token ausente (`null` / `undefined`) | 400 | `TOKEN_REQUIRED` |
| Token no tiene 5 segmentos Base64URL | 400 | `INVALID_JWE_FORMAT` |
| Token no puede descifrarse (llave incorrecta, ciphertext corrupto) | 422 | `DECRYPTION_FAILED` |
| Llave privada no disponible o malformada | 500 | `KEY_CONFIG_ERROR` |
| Error inesperado | 500 | `INTERNAL_ERROR` |

```json
{
  "statusCode": 422,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"error\": \"DECRYPTION_FAILED\", \"message\": \"Decryption failed: the token could not be decrypted with the available key\"}"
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
cd packages/jose-decryptor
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
npm run test:decryptor
```

### Resultado esperado

```
PASS tests/validator.test.js
PASS tests/crypto.test.js
PASS tests/handler.test.js
PASS tests/decryptor.property.test.js

Test Suites: 4 passed, 4 total
Tests:       XX passed, XX total
Branches:    ≥ 80%
```

---

## Estructura del paquete

```
packages/jose-decryptor/
├── src/
│   ├── handler.js      # Entry point Lambda — normaliza evento, orquesta flujo
│   ├── validator.js    # Valida token JWE: presencia (null/undefined) y formato (5 segmentos)
│   └── crypto.js       # Descifra con compactDecrypt (RSA-OAEP-256 + A256GCM)
├── tests/
│   ├── validator.test.js              # Tests unitarios del validador
│   ├── crypto.test.js                 # Tests unitarios del módulo de descifrado
│   ├── handler.test.js                # Tests del handler con mocks
│   └── decryptor.property.test.js    # Property-based tests (fast-check)
├── package.json
└── README.md
```

---

## Evidencia de funcionamiento

### Invocación de descifrado — AWS Lambda Console

> **Input (JWE token):**
> ```
> eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0
> .[encrypted_key].[iv].[ciphertext].[tag]
> ```
>
> **Output (payload JSON descifrado):**
> ```json
> { "userId": 123, "name": "Alice", "role": "admin" }
> ```

![Invocación exitosa de jose-decryptor](docs/decryptor-demo.png)

> 📸 Reemplazar `docs/decryptor-demo.png` con una captura real tras el despliegue en AWS.

---

## Flujo completo encryptor → decryptor

```
jose-encryptor                          jose-decryptor
──────────────                          ──────────────
{ userId: 123 }  ──[RSA-OAEP-256]──►  eyJhbGci...tag
                                              │
                                    [RSA-OAEP-256 decrypt]
                                              │
                                        { userId: 123 }
```

Ambas funciones comparten el mismo par de llaves RSA almacenado en AWS Secrets Manager:
- `jose-encryptor` → accede solo a `/jwe-lambda/public-key`
- `jose-decryptor` → accede solo a `/jwe-lambda/private-key`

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
