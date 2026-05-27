# Requirements Document

## Introduction

Este feature consiste en dos funciones AWS Lambda independientes que implementan cifrado y descifrado de payloads usando el estándar JWE (JSON Web Encryption) con criptografía asimétrica RSA. La función `jose-encryptor` recibe un payload JSON y retorna un token JWE cifrado; la función `jose-decryptor` recibe un token JWE y retorna el payload JSON descifrado. Ambas funciones comparten un par de llaves RSA (pública/privada) gestionadas de forma segura. El desarrollo sigue la metodología Spec-Driven Development (SDD) con pruebas unitarias documentadas.

## Glossary

- **JWE**: JSON Web Encryption — estándar RFC 7516 para representar contenido cifrado usando estructuras JSON.
- **JWT**: JSON Web Token — estándar RFC 7519 para representar claims entre dos partes.
- **RSA**: Algoritmo de criptografía asimétrica de clave pública/privada.
- **Payload**: Objeto JSON arbitrario que se desea cifrar o que se obtiene al descifrar.
- **JWE_Token**: Cadena de texto en formato JWE Compact Serialization (cinco segmentos separados por puntos).
- **RSA_Key_Pair**: Par de llaves asimétricas RSA (pública y privada) de mínimo 2048 bits.
- **Public_Key**: Llave pública RSA usada para cifrar el Content Encryption Key (CEK).
- **Private_Key**: Llave privada RSA usada para descifrar el Content Encryption Key (CEK).
- **Encryptor**: La función AWS Lambda `jose-encryptor` responsable de cifrar payloads.
- **Decryptor**: La función AWS Lambda `jose-decryptor` responsable de descifrar tokens JWE.
- **Key_Store**: Mecanismo de almacenamiento seguro de llaves (AWS Secrets Manager o variables de entorno cifradas).
- **CEK**: Content Encryption Key — llave simétrica de 256 bits generada aleatoriamente para cifrar el contenido.
- **Algorithm**: Algoritmo de cifrado de llave asimétrica; se usará `RSA-OAEP-256`.
- **Encryption**: Algoritmo de cifrado de contenido simétrico; se usará `A256GCM`.
- **Lambda_Event**: Objeto JSON recibido por la función Lambda como entrada desde AWS.
- **Lambda_Response**: Objeto JSON retornado por la función Lambda como salida hacia AWS.

---

## Requirements

### Requirement 1: Generación y gestión del par de llaves RSA

**User Story:** As a system administrator, I want to generate and securely store an RSA key pair, so that both Lambda functions can use the same keys for encryption and decryption operations.

#### Acceptance Criteria

1. THE Key_Store SHALL store an RSA_Key_Pair of at least 2048 bits in PEM format.
2. WHEN the Encryptor initializes, THE Encryptor SHALL retrieve the Public_Key from the Key_Store within 5 seconds.
3. WHEN the Decryptor initializes, THE Decryptor SHALL retrieve the Private_Key from the Key_Store within 5 seconds.
4. IF the Key_Store is unavailable during initialization, THEN THE Encryptor SHALL abort initialization and return an error response with HTTP status 500 and a message indicating that the key store could not be reached.
5. IF the Key_Store is unavailable during initialization, THEN THE Decryptor SHALL abort initialization and return an error response with HTTP status 500 and a message indicating that the key store could not be reached.
6. THE Key_Store SHALL store keys in PEM format.
7. IF the key retrieved from the Key_Store is absent or malformed, THEN THE function SHALL abort initialization and return an error response with HTTP status 500 and a message indicating a key configuration error.

---

### Requirement 2: Cifrado de payloads (jose-encryptor)

**User Story:** As an API consumer, I want to send a JSON payload to the Encryptor Lambda and receive a JWE token, so that sensitive data is protected during transmission and storage.

#### Acceptance Criteria

1. WHEN a Lambda_Event containing a valid JSON payload is received, THE Encryptor SHALL produce a JWE_Token using Algorithm `RSA-OAEP-256` and Encryption `A256GCM`.
2. WHEN a Lambda_Event containing a valid JSON payload is received, THE Encryptor SHALL return a Lambda_Response with HTTP status 200 and a JSON object containing a `token` field with the JWE_Token value in the response body.
3. THE Encryptor SHALL produce a JWE_Token in JWE Compact Serialization format (five dot-separated Base64URL segments).
4. IF the Lambda_Event body is missing, empty, or whitespace-only, THEN THE Encryptor SHALL return a Lambda_Response with HTTP status 400 and an error message indicating the payload is required.
5. IF the Lambda_Event body is not valid JSON, THEN THE Encryptor SHALL return a Lambda_Response with HTTP status 400 and an error message indicating invalid JSON format.
6. IF the Lambda_Event body exceeds 1 MB in size, THEN THE Encryptor SHALL return a Lambda_Response with HTTP status 400 and an error message indicating the payload is too large.
7. IF the Public_Key is absent or cannot be loaded from the Key_Store, THEN THE Encryptor SHALL return a Lambda_Response with HTTP status 500 and an error message indicating a key configuration error.
8. IF the Public_Key is malformed or cryptographically invalid, THEN THE Encryptor SHALL return a Lambda_Response with HTTP status 500 and an error message indicating a key configuration error.
9. WHEN a Lambda_Event containing a valid JSON payload is received, THE Encryptor SHALL generate a cryptographically random 256-bit CEK independently per operation, such that no two operations share the same CEK.

---

### Requirement 3: Descifrado de tokens JWE (jose-decryptor)

**User Story:** As an API consumer, I want to send a JWE token to the Decryptor Lambda and receive the original JSON payload, so that I can access the protected data.

#### Acceptance Criteria

1. WHEN a Lambda_Event containing a valid JWE_Token is received, THE Decryptor SHALL decrypt the token using the Private_Key and return a Lambda_Response with HTTP status 200 and the decrypted Payload as a JSON object in the response body.
2. IF the Lambda_Event body is missing or empty, THEN THE Decryptor SHALL return a Lambda_Response with HTTP status 400 and an error message indicating the JWE token is required.
3. IF the Lambda_Event body contains a malformed JWE_Token (not five dot-separated Base64url segments), THEN THE Decryptor SHALL return a Lambda_Response with HTTP status 400 and an error message indicating invalid JWE format.
4. IF the JWE_Token cannot be decrypted using the available Private_Key (including key mismatch, corrupted ciphertext, or unsupported algorithm), THEN THE Decryptor SHALL return a Lambda_Response with HTTP status 422 and an error message indicating decryption failure.
5. IF the Private_Key is missing, malformed, or otherwise invalid at the time of decryption, THEN THE Decryptor SHALL return a Lambda_Response with HTTP status 500 and an error message indicating a key configuration error.

---

### Requirement 4: Round-trip de cifrado/descifrado

**User Story:** As a developer, I want to verify that encrypting and then decrypting a payload returns the original data, so that I can trust the integrity of the encryption pipeline.

#### Acceptance Criteria

1. WHEN the Encryptor encrypts a Payload containing at least one field and the Decryptor decrypts the resulting JWE_Token, THE Decryptor SHALL return a Payload that is field-for-field identical to the original, with each field name, value, and data type matching exactly.
2. THE Encryptor and THE Decryptor SHALL preserve all JSON field names and values through the round-trip operation, including nested objects, arrays, strings, numbers (with floating-point precision up to 15 significant digits and integers in the range −2⁵³ to 2⁵³), booleans, and null values.
3. WHEN the same Payload is encrypted twice, THE Encryptor SHALL produce two different JWE_Token values, and both tokens SHALL decrypt to the original Payload.

---

### Requirement 5: Pruebas unitarias

**User Story:** As a developer, I want comprehensive unit tests for both Lambda functions, so that I can verify correctness and prevent regressions.

#### Acceptance Criteria

1. THE Encryptor test suite SHALL include a test that verifies a valid JSON payload produces a JWE_Token in Compact Serialization format (five dot-separated segments).
2. THE Encryptor test suite SHALL include a test that verifies an empty body returns HTTP status 400.
3. THE Encryptor test suite SHALL include a test that verifies an invalid JSON body returns HTTP status 400.
4. THE Decryptor test suite SHALL include a test that verifies a valid JWE_Token returns a Lambda_Response with HTTP status 200 and a Payload that is semantically equivalent to the original (same field names, values, and types per Requirement 4 criterion 2).
5. THE Decryptor test suite SHALL include a test that verifies an empty body returns HTTP status 400.
6. THE Decryptor test suite SHALL include a test that verifies a malformed JWE_Token returns HTTP status 400.
7. THE Decryptor test suite SHALL include a test that verifies a JWE_Token encrypted with a different key returns HTTP status 422.
8. THE Encryptor test suite SHALL include a property-based test that verifies the round-trip property: for any valid JSON object containing nested objects, arrays, strings, numbers, booleans, and null values, encrypting with the Encryptor and decrypting with the Decryptor returns the original object.
9. THE Encryptor test suite and THE Decryptor test suite SHALL each achieve a minimum of 80% branch coverage.
10. All unit tests SHALL mock the Key_Store and RSA keys to ensure test isolation and avoid external dependencies.
11. Both test suites SHALL include a test that verifies Key_Store unavailability returns HTTP status 500.
12. Both test suites SHALL include a test that verifies a malformed or invalid key returns HTTP status 500.

---

### Requirement 6: Despliegue en AWS

**User Story:** As a system administrator, I want both Lambda functions deployed to AWS, so that they are accessible as live endpoints.

#### Acceptance Criteria

1. THE Encryptor SHALL be deployed as an independent AWS Lambda function named `jose-encryptor`.
2. THE Decryptor SHALL be deployed as an independent AWS Lambda function named `jose-decryptor`.
3. WHEN the Encryptor is invoked via AWS Lambda direct invocation or API Gateway with a valid JSON payload, THE Encryptor SHALL return a Lambda_Response with HTTP status 200 and a JWE_Token.
4. WHEN the Decryptor is invoked via AWS Lambda direct invocation or API Gateway with a valid JWE_Token, THE Decryptor SHALL return a Lambda_Response with HTTP status 200 and the decrypted Payload.
5. THE Key_Store SHALL be configured in the deployment environment so that the Encryptor can access the Public_Key and the Decryptor can access the Private_Key at runtime, evidenced by successful invocations of both functions.
6. IF the Key_Store is unavailable at runtime, THEN THE deployed function SHALL return HTTP status 500 and a message indicating the key store could not be reached.

---

### Requirement 7: Documentación

**User Story:** As a developer or reviewer, I want each Lambda function to have a README documenting its usage and behavior, so that I can understand and operate the functions without reading the source code.

#### Acceptance Criteria

1. THE Encryptor README SHALL describe the expected Lambda_Event input format with a JSON example.
2. THE Encryptor README SHALL describe the Lambda_Response output format with a JWE_Token example.
3. THE Encryptor README SHALL include instructions to run the unit tests locally, specifying runtime prerequisites, the dependency installation command, and the exact test execution command.
4. THE Decryptor README SHALL describe the expected Lambda_Event input format with a JWE_Token example.
5. THE Decryptor README SHALL describe the Lambda_Response output format with a JSON Payload example.
6. THE Decryptor README SHALL include instructions to run the unit tests locally, specifying runtime prerequisites, the dependency installation command, and the exact test execution command.
7. THE Encryptor README SHALL include at least one image that visibly shows both the invocation input (JSON payload) and the corresponding output (JWE_Token) from a successful encryption invocation.
8. THE Decryptor README SHALL include at least one image that visibly shows both the invocation input (JWE_Token) and the corresponding output (JSON payload) from a successful decryption invocation.
