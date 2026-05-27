# Design Document — jwe-lambda-functions

## Overview

Este feature implementa dos funciones AWS Lambda independientes que exponen un pipeline de cifrado/descifrado JWE (JSON Web Encryption) basado en criptografía asimétrica RSA:

- **`jose-encryptor`**: recibe un payload JSON arbitrario y devuelve un token JWE en formato Compact Serialization.
- **`jose-decryptor`**: recibe un token JWE y devuelve el payload JSON original descifrado.

Ambas funciones comparten el mismo par de llaves RSA (pública/privada) almacenado en AWS Secrets Manager (producción) o en variables de entorno (desarrollo/test). El cifrado usa el algoritmo `RSA-OAEP-256` para proteger la Content Encryption Key (CEK) y `A256GCM` para cifrar el contenido. La implementación se realiza en Node.js con la librería [`jose`](https://github.com/panva/jose).

### Objetivos de diseño

- **Seguridad**: cada operación genera un CEK aleatorio de 256 bits; las llaves nunca se exponen en logs ni en respuestas.
- **Aislamiento**: las dos funciones son completamente independientes; no comparten código de runtime ni estado.
- **Testabilidad**: toda la lógica de negocio está desacoplada del handler de Lambda para facilitar pruebas unitarias y property-based testing.
- **Observabilidad**: errores estructurados con códigos HTTP semánticos y mensajes descriptivos.

---

## Architecture

### Diagrama de componentes

```mermaid
graph TD
    subgraph AWS Cloud
        subgraph Lambda: jose-encryptor
            EH[Handler\nencryptor/handler.js]
            EV[Validator\nencryptor/validator.js]
            EC[Crypto\nencryptor/crypto.js]
            EK[KeyLoader\nshared/keyLoader.js]
        end

        subgraph Lambda: jose-decryptor
            DH[Handler\ndecryptor/handler.js]
            DV[Validator\ndecryptor/validator.js]
            DC[Crypto\ndecryptor/crypto.js]
            DK[KeyLoader\nshared/keyLoader.js]
        end

        SM[AWS Secrets Manager]
    end

    Client -->|JSON payload| EH
    EH --> EV
    EV --> EC
    EC --> EK
    EK -->|Public Key PEM| EC
    EK <-->|GetSecretValue| SM
    EC -->|JWE Token| EH
    EH -->|{ token }| Client

    Client2[Client] -->|JWE Token| DH
    DH --> DV
    DV --> DC
    DC --> DK
    DK -->|Private Key PEM| DC
    DK <-->|GetSecretValue| SM
    DC -->|JSON payload| DH
    DH -->|{ payload }| Client2
```

### Flujo de datos — Encryptor

```mermaid
sequenceDiagram
    participant C as Caller
    participant H as Handler
    participant V as Validator
    participant K as KeyLoader
    participant CR as Crypto (jose)
    participant SM as Secrets Manager

    C->>H: Lambda Event { body: "{...}" }
    H->>V: validate(body)
    V-->>H: parsed JSON payload
    H->>K: getPublicKey()
    K->>SM: GetSecretValue(PUBLIC_KEY_SECRET)
    SM-->>K: PEM string
    K-->>H: CryptoKey (importado)
    H->>CR: encrypt(payload, publicKey)
    CR-->>H: JWE Compact Token
    H-->>C: { statusCode: 200, body: { token } }
```

### Flujo de datos — Decryptor

```mermaid
sequenceDiagram
    participant C as Caller
    participant H as Handler
    participant V as Validator
    participant K as KeyLoader
    participant CR as Crypto (jose)
    participant SM as Secrets Manager

    C->>H: Lambda Event { body: "{token: '...'}" }
    H->>V: validate(body)
    V-->>H: JWE token string
    H->>K: getPrivateKey()
    K->>SM: GetSecretValue(PRIVATE_KEY_SECRET)
    SM-->>K: PEM string
    K-->>H: CryptoKey (importado)
    H->>CR: decrypt(token, privateKey)
    CR-->>H: plaintext payload
    H-->>C: { statusCode: 200, body: payload }
```

---

## Components and Interfaces

### Estructura de directorios

```
lambdas/
├── packages/
│   ├── jose-encryptor/
│   │   ├── src/
│   │   │   ├── handler.js          # Entry point Lambda
│   │   │   ├── validator.js        # Validación de input
│   │   │   └── crypto.js           # Lógica de cifrado JWE
│   │   ├── tests/
│   │   │   ├── handler.test.js
│   │   │   ├── validator.test.js
│   │   │   ├── crypto.test.js
│   │   │   └── roundtrip.property.test.js
│   │   ├── package.json
│   │   └── README.md
│   ├── jose-decryptor/
│   │   ├── src/
│   │   │   ├── handler.js          # Entry point Lambda
│   │   │   ├── validator.js        # Validación de input
│   │   │   └── crypto.js           # Lógica de descifrado JWE
│   │   ├── tests/
│   │   │   ├── handler.test.js
│   │   │   ├── validator.test.js
│   │   │   ├── crypto.test.js
│   │   │   └── decryptor.property.test.js
│   │   ├── package.json
│   │   └── README.md
│   └── shared/
│       ├── src/
│       │   └── keyLoader.js        # Carga de llaves desde Key_Store
│       └── tests/
│           └── keyLoader.test.js
├── scripts/
│   └── generate-keys.js            # Genera par RSA y lo sube a Secrets Manager
├── package.json                    # Workspace root (npm workspaces)
└── README.md
```

### Módulo `shared/keyLoader.js`

Responsabilidad: abstraer el origen de las llaves (Secrets Manager vs. variables de entorno).

```typescript
// Interfaz conceptual
interface KeyLoader {
  getPublicKey(): Promise<CryptoKey>   // importa PEM → CryptoKey para cifrado
  getPrivateKey(): Promise<CryptoKey>  // importa PEM → CryptoKey para descifrado
}
```

**Estrategia de carga:**
1. Si `process.env.PUBLIC_KEY_PEM` / `process.env.PRIVATE_KEY_PEM` están definidas → usar directamente (dev/test).
2. Si no → llamar a `SecretsManagerClient.getSecretValue()` con el nombre configurado en `process.env.PUBLIC_KEY_SECRET_NAME` / `process.env.PRIVATE_KEY_SECRET_NAME`.
3. Importar el PEM con `jose.importSPKI` (pública) o `jose.importPKCS8` (privada).
4. Cachear la llave importada en memoria para el ciclo de vida del contenedor Lambda (warm start).

### Módulo `jose-encryptor/src/validator.js`

```typescript
interface EncryptorValidator {
  // Retorna el payload parseado o lanza EncryptorValidationError
  validateAndParse(rawBody: string | null | undefined): Record<string, unknown>
}
```

Reglas de validación:
- `rawBody` nulo, vacío o solo espacios → `400 PAYLOAD_REQUIRED`
- `rawBody` no parseable como JSON → `400 INVALID_JSON`
- `rawBody` mayor a 1 MB (1 048 576 bytes) → `400 PAYLOAD_TOO_LARGE`

### Módulo `jose-encryptor/src/crypto.js`

```typescript
interface EncryptorCrypto {
  // Cifra payload con la llave pública; retorna JWE Compact Serialization
  encrypt(payload: Record<string, unknown>, publicKey: CryptoKey): Promise<string>
}
```

Implementación con `new CompactEncrypt(plaintext).setProtectedHeader({ alg: 'RSA-OAEP-256', enc: 'A256GCM' }).encrypt(publicKey)`.

### Módulo `jose-decryptor/src/validator.js`

```typescript
interface DecryptorValidator {
  // Retorna el token JWE o lanza DecryptorValidationError
  validateToken(rawBody: string | null | undefined): string
}
```

Reglas de validación:
- `rawBody` nulo o vacío → `400 TOKEN_REQUIRED`
- Token no tiene exactamente 5 segmentos separados por `.` → `400 INVALID_JWE_FORMAT`

### Módulo `jose-decryptor/src/crypto.js`

```typescript
interface DecryptorCrypto {
  // Descifra token con la llave privada; retorna payload JSON
  decrypt(token: string, privateKey: CryptoKey): Promise<Record<string, unknown>>
}
```

Implementación con `compactDecrypt(token, privateKey)`. Errores de `jose` (key mismatch, ciphertext corrupto, algoritmo no soportado) se mapean a `422 DECRYPTION_FAILED`.

### Handlers Lambda

Ambos handlers siguen el mismo patrón:

```javascript
export const handler = async (event) => {
  try {
    const body = typeof event.body === 'string' ? event.body : JSON.stringify(event.body ?? event)
    // 1. Validar input
    // 2. Cargar llave
    // 3. Ejecutar operación criptográfica
    // 4. Retornar respuesta 200
  } catch (err) {
    return buildErrorResponse(err)
  }
}
```

La función `buildErrorResponse` mapea tipos de error a códigos HTTP:

| Tipo de error              | HTTP Status |
|---------------------------|-------------|
| `ValidationError`         | 400         |
| `KeyConfigurationError`   | 500         |
| `DecryptionError`         | 422         |
| Error desconocido         | 500         |

---

## Data Models

### Lambda Event (entrada)

Ambas funciones aceptan eventos en dos formatos:

**Formato API Gateway (HTTP)**
```json
{
  "body": "{\"field\": \"value\"}",
  "headers": { "Content-Type": "application/json" },
  "httpMethod": "POST"
}
```

**Formato invocación directa**
```json
{
  "field": "value"
}
```

El handler normaliza ambos formatos antes de pasar al validador.

### Encryptor — Input payload

Cualquier objeto JSON válido. Ejemplos:
```json
{ "userId": 123, "data": "sensitive", "nested": { "key": true } }
```

### Encryptor — Lambda Response (éxito)

```json
{
  "statusCode": 200,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"token\": \"eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0...\"}"
}
```

El campo `token` contiene el JWE en Compact Serialization: `header.encryptedKey.iv.ciphertext.tag` (5 segmentos Base64URL separados por `.`).

### Decryptor — Input

```json
{
  "body": "{\"token\": \"eyJhbGciOiJSU0EtT0FFUC0yNTYiLCJlbmMiOiJBMjU2R0NNIn0...\"}"
}
```

### Decryptor — Lambda Response (éxito)

```json
{
  "statusCode": 200,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"userId\": 123, \"data\": \"sensitive\", \"nested\": {\"key\": true}}"
}
```

### Lambda Response (error)

```json
{
  "statusCode": 400,
  "headers": { "Content-Type": "application/json" },
  "body": "{\"error\": \"INVALID_JSON\", \"message\": \"Request body is not valid JSON\"}"
}
```

### Modelo de error

```typescript
interface ErrorResponse {
  error: string    // Código de error en SCREAMING_SNAKE_CASE
  message: string  // Descripción legible
}
```

Códigos de error definidos:

| Código                  | Status | Descripción                                      |
|------------------------|--------|--------------------------------------------------|
| `PAYLOAD_REQUIRED`     | 400    | Body ausente, vacío o solo espacios              |
| `INVALID_JSON`         | 400    | Body no es JSON válido                           |
| `PAYLOAD_TOO_LARGE`    | 400    | Body supera 1 MB                                 |
| `TOKEN_REQUIRED`       | 400    | Token JWE ausente o vacío                        |
| `INVALID_JWE_FORMAT`   | 400    | Token no tiene 5 segmentos Base64URL             |
| `DECRYPTION_FAILED`    | 422    | Token no pudo descifrarse (llave, algoritmo, etc)|
| `KEY_CONFIG_ERROR`     | 500    | Llave ausente, malformada o Key_Store inaccesible|
| `INTERNAL_ERROR`       | 500    | Error inesperado                                 |

### Variables de entorno

| Variable                    | Función      | Descripción                                          |
|-----------------------------|-------------|------------------------------------------------------|
| `PUBLIC_KEY_PEM`            | Encryptor   | PEM de llave pública (dev/test)                      |
| `PUBLIC_KEY_SECRET_NAME`    | Encryptor   | Nombre del secreto en Secrets Manager (producción)   |
| `PRIVATE_KEY_PEM`           | Decryptor   | PEM de llave privada (dev/test)                      |
| `PRIVATE_KEY_SECRET_NAME`   | Decryptor   | Nombre del secreto en Secrets Manager (producción)   |
| `AWS_REGION`                | Ambas       | Región AWS para el cliente de Secrets Manager        |
| `NODE_ENV`                  | Ambas       | `production` | `development` | `test`               |

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Round-trip preserves payload

*For any* valid JSON object (incluyendo objetos anidados, arrays, strings, números, booleanos y null), cifrar el objeto con el Encryptor y descifrar el token resultante con el Decryptor SHALL producir un objeto que es profundamente igual al original, con cada nombre de campo, valor y tipo de dato coincidiendo exactamente.

**Validates: Requirements 4.1, 4.2, 3.1**

### Property 2: Encryptor output is well-formed JWE

*For any* payload JSON válido, el Encryptor SHALL retornar una respuesta con `statusCode` 200 cuyo campo `token` es un string con exactamente 5 segmentos separados por `.`, y cuyo header decodificado contiene `alg: "RSA-OAEP-256"` y `enc: "A256GCM"`.

**Validates: Requirements 2.1, 2.2, 2.3**

### Property 3: Whitespace-only body rejected by Encryptor

*For any* string compuesto enteramente de caracteres de espacio en blanco (espacios, tabs, saltos de línea), el Encryptor SHALL retornar una respuesta con `statusCode` 400 y código de error `PAYLOAD_REQUIRED`.

**Validates: Requirements 2.4**

### Property 4: Invalid JSON body rejected by Encryptor

*For any* string que no sea JSON válido (excluyendo strings vacíos o solo espacios), el Encryptor SHALL retornar una respuesta con `statusCode` 400 y código de error `INVALID_JSON`.

**Validates: Requirements 2.5**

### Property 5: Malformed key causes 500 in Encryptor

*For any* string que no sea un PEM de llave pública RSA válida, cuando el KeyLoader retorna ese string como llave pública, el Encryptor SHALL retornar una respuesta con `statusCode` 500 y código de error `KEY_CONFIG_ERROR`.

**Validates: Requirements 1.7, 2.7, 2.8**

### Property 6: Malformed key causes 500 in Decryptor

*For any* string que no sea un PEM de llave privada RSA válida, cuando el KeyLoader retorna ese string como llave privada, el Decryptor SHALL retornar una respuesta con `statusCode` 500 y código de error `KEY_CONFIG_ERROR`.

**Validates: Requirements 1.7, 3.5**

### Property 7: Malformed JWE token rejected by Decryptor

*For any* string que no tenga exactamente 5 segmentos separados por `.` (o cuyos segmentos no sean Base64URL válido), el Decryptor SHALL retornar una respuesta con `statusCode` 400 y código de error `INVALID_JWE_FORMAT`.

**Validates: Requirements 3.3**

### Property 8: Wrong-key JWE causes 422 in Decryptor

*For any* token JWE válido cifrado con una llave pública RSA diferente a la llave privada configurada en el Decryptor, el Decryptor SHALL retornar una respuesta con `statusCode` 422 y código de error `DECRYPTION_FAILED`.

**Validates: Requirements 3.4**

### Property 9: Encryption is non-deterministic

*For any* payload JSON válido, cifrar el mismo payload dos veces SHALL producir dos tokens JWE distintos, y ambos tokens SHALL descifrar al payload original.

**Validates: Requirements 2.9, 4.3**

---

## Error Handling

### Jerarquía de errores

```
AppError (base)
├── ValidationError          → HTTP 400
│   ├── PayloadRequiredError
│   ├── InvalidJsonError
│   ├── PayloadTooLargeError
│   ├── TokenRequiredError
│   └── InvalidJweFormatError
├── KeyConfigurationError    → HTTP 500
└── DecryptionError          → HTTP 422
```

### Principios de manejo de errores

1. **No exponer detalles internos**: los mensajes de error son descriptivos pero no revelan stack traces, nombres de secretos ni detalles de implementación criptográfica.
2. **Logging estructurado**: todos los errores se loguean con `console.error` incluyendo `requestId` (de `context.awsRequestId`), tipo de error y mensaje. Los errores 500 incluyen el stack trace en el log pero no en la respuesta.
3. **Fail fast**: si la llave no puede cargarse, la función retorna inmediatamente sin intentar la operación criptográfica.
4. **Errores de `jose`**: la librería lanza errores tipados (`JWEDecryptionFailed`, `JWEInvalid`, etc.) que se mapean explícitamente a los códigos de error del dominio.

### Tabla de mapeo de errores

| Condición                                    | Código de error        | HTTP |
|---------------------------------------------|------------------------|------|
| Body nulo, vacío o solo espacios             | `PAYLOAD_REQUIRED`     | 400  |
| Body no es JSON válido                       | `INVALID_JSON`         | 400  |
| Body > 1 MB                                  | `PAYLOAD_TOO_LARGE`    | 400  |
| Token JWE ausente o vacío                    | `TOKEN_REQUIRED`       | 400  |
| Token no tiene 5 segmentos Base64URL         | `INVALID_JWE_FORMAT`   | 400  |
| Token no descifrable (llave, algoritmo, etc) | `DECRYPTION_FAILED`    | 422  |
| Llave ausente, malformada o Key_Store caído  | `KEY_CONFIG_ERROR`     | 500  |
| Error inesperado                             | `INTERNAL_ERROR`       | 500  |

---

## Testing Strategy

### Enfoque dual

Las pruebas combinan dos enfoques complementarios:

- **Pruebas unitarias con Jest**: verifican ejemplos concretos, casos límite y condiciones de error específicas. Todas las dependencias externas (Secrets Manager, `jose`) se mockean.
- **Pruebas de propiedades con fast-check**: verifican propiedades universales sobre el espacio de inputs. Cada propiedad se ejecuta con un mínimo de 100 iteraciones.

### Librería de property-based testing

Se usa **[fast-check](https://fast-check.io/)** (v3.x) para Node.js. Es la librería PBT más madura del ecosistema JS/TS, con soporte nativo para Jest y generadores arbitrarios para todos los tipos JSON.

```bash
npm install --save-dev fast-check
```

### Estructura de pruebas por función

#### `jose-encryptor`

| Archivo                          | Tipo       | Cubre                                      |
|----------------------------------|------------|--------------------------------------------|
| `validator.test.js`              | Unit       | Req 2.4, 2.5, 2.6                          |
| `crypto.test.js`                 | Unit       | Req 2.1, 2.3                               |
| `handler.test.js`                | Unit       | Req 2.2, 2.7, 1.4                          |
| `roundtrip.property.test.js`     | Property   | Props 1, 2, 3, 4, 5, 9                     |

#### `jose-decryptor`

| Archivo                          | Tipo       | Cubre                                      |
|----------------------------------|------------|--------------------------------------------|
| `validator.test.js`              | Unit       | Req 3.2, 3.3                               |
| `crypto.test.js`                 | Unit       | Req 3.1, 3.4                               |
| `handler.test.js`                | Unit       | Req 3.5, 1.5                               |
| `decryptor.property.test.js`     | Property   | Props 6, 7, 8                              |

#### `shared/keyLoader`

| Archivo                          | Tipo       | Cubre                                      |
|----------------------------------|------------|--------------------------------------------|
| `keyLoader.test.js`              | Unit       | Req 1.2, 1.3, 1.4, 1.5, 1.7               |

### Configuración de property tests

Cada test de propiedad debe:
1. Ejecutarse con mínimo 100 iteraciones (`numRuns: 100`).
2. Incluir un comentario de tag referenciando la propiedad del diseño.
3. Mockear el KeyLoader para aislar la lógica criptográfica de las dependencias externas.

```javascript
// Feature: jwe-lambda-functions, Property 1: Round-trip preserves payload
it('round-trip preserves any valid JSON payload', async () => {
  await fc.assert(
    fc.asyncProperty(fc.jsonValue(), async (payload) => {
      const encryptResult = await encryptHandler({ body: JSON.stringify(payload) })
      const { token } = JSON.parse(encryptResult.body)
      const decryptResult = await decryptHandler({ body: JSON.stringify({ token }) })
      expect(decryptResult.statusCode).toBe(200)
      expect(JSON.parse(decryptResult.body)).toEqual(payload)
    }),
    { numRuns: 100 }
  )
})
```

### Generadores fast-check relevantes

| Propiedad | Generador fast-check                                      |
|-----------|-----------------------------------------------------------|
| Prop 1    | `fc.jsonValue()` — cualquier valor JSON válido            |
| Prop 2    | `fc.jsonValue()` — payloads válidos                       |
| Prop 3    | `fc.stringOf(fc.constantFrom(' ', '\t', '\n', '\r'))`     |
| Prop 4    | `fc.string()` filtrado para excluir JSON válido           |
| Prop 5    | `fc.string()` — strings arbitrarios como PEM falso        |
| Prop 6    | `fc.string()` — strings arbitrarios como PEM falso        |
| Prop 7    | `fc.string()` filtrado para excluir JWE válido            |
| Prop 8    | JWE generado con un par de llaves diferente               |
| Prop 9    | `fc.jsonValue()` — mismo payload cifrado dos veces        |

### Cobertura mínima

Ambas suites deben alcanzar **≥ 80% de cobertura de ramas** (Requirement 5.9). Se configura en Jest:

```json
{
  "jest": {
    "coverageThreshold": {
      "global": { "branches": 80 }
    }
  }
}
```

### Mocking de dependencias

Todas las pruebas unitarias y de propiedades mockean:
- `shared/keyLoader.js`: retorna llaves RSA pre-generadas en memoria para tests.
- `@aws-sdk/client-secrets-manager`: no se invoca en ningún test unitario.

Las llaves RSA de test se generan una vez en un `beforeAll` usando `jose.generateKeyPair('RSA-OAEP-256', { modulusLength: 2048 })`.

---

## Deployment Strategy

### Empaquetado

Cada función se empaqueta de forma independiente como un archivo ZIP que contiene:
- `src/` — código fuente de la función
- `node_modules/` — dependencias de producción (`jose`, `@aws-sdk/client-secrets-manager`)

El script de empaquetado:
```bash
cd packages/jose-encryptor
npm ci --omit=dev
zip -r ../../dist/jose-encryptor.zip src/ node_modules/
```

### Configuración de Lambda

| Parámetro              | jose-encryptor          | jose-decryptor          |
|------------------------|-------------------------|-------------------------|
| Runtime                | `nodejs20.x`            | `nodejs20.x`            |
| Handler                | `src/handler.handler`   | `src/handler.handler`   |
| Timeout                | 10 segundos             | 10 segundos             |
| Memory                 | 256 MB                  | 256 MB                  |
| Architecture           | `arm64` (Graviton2)     | `arm64` (Graviton2)     |

### Gestión de llaves RSA

**Generación inicial:**
```bash
node scripts/generate-keys.js
# Genera par RSA-2048, sube a Secrets Manager:
# - /jwe-lambda/public-key  → PEM de llave pública
# - /jwe-lambda/private-key → PEM de llave privada
```

**Producción (Secrets Manager):**
- Variables de entorno en Lambda: `PUBLIC_KEY_SECRET_NAME=/jwe-lambda/public-key`
- IAM Role del Encryptor: permiso `secretsmanager:GetSecretValue` solo sobre el secreto de llave pública.
- IAM Role del Decryptor: permiso `secretsmanager:GetSecretValue` solo sobre el secreto de llave privada.
- Principio de mínimo privilegio: el Encryptor nunca tiene acceso a la llave privada.

**Desarrollo/Test:**
- Variables de entorno: `PUBLIC_KEY_PEM` y `PRIVATE_KEY_PEM` con los PEM directamente.
- El KeyLoader detecta la presencia de estas variables y omite la llamada a Secrets Manager.

### Diagrama de despliegue

```mermaid
graph LR
    subgraph AWS Account
        subgraph IAM
            ER[Role: encryptor-role\nsecretsmanager:GetSecretValue\n/jwe-lambda/public-key]
            DR[Role: decryptor-role\nsecretsmanager:GetSecretValue\n/jwe-lambda/private-key]
        end

        subgraph Secrets Manager
            PK[Secret: /jwe-lambda/public-key]
            SK[Secret: /jwe-lambda/private-key]
        end

        subgraph Lambda
            EL[jose-encryptor\nRuntime: nodejs20.x]
            DL[jose-decryptor\nRuntime: nodejs20.x]
        end

        EL -->|assume| ER
        DL -->|assume| DR
        ER -->|GetSecretValue| PK
        DR -->|GetSecretValue| SK
    end
```

### Despliegue manual (AWS CLI)

```bash
# Crear función Encryptor
aws lambda create-function \
  --function-name jose-encryptor \
  --runtime nodejs20.x \
  --handler src/handler.handler \
  --role arn:aws:iam::ACCOUNT_ID:role/encryptor-role \
  --zip-file fileb://dist/jose-encryptor.zip \
  --environment Variables="{PUBLIC_KEY_SECRET_NAME=/jwe-lambda/public-key,AWS_REGION=us-east-1}" \
  --timeout 10 \
  --memory-size 256

# Crear función Decryptor
aws lambda create-function \
  --function-name jose-decryptor \
  --runtime nodejs20.x \
  --handler src/handler.handler \
  --role arn:aws:iam::ACCOUNT_ID:role/decryptor-role \
  --zip-file fileb://dist/jose-decryptor.zip \
  --environment Variables="{PRIVATE_KEY_SECRET_NAME=/jwe-lambda/private-key,AWS_REGION=us-east-1}" \
  --timeout 10 \
  --memory-size 256
```
