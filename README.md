# PulseStack Backend — Authentication and Workspace APIs

Read the [implementation guide](IMPLEMENTATION.md) for the frontend and backend flows, workspace examples, data model and test results.

## Sessions

Run `npm ci`, copy `.env.example` to `.env`, set a random private JWT_SECRET and start MongoDB before `npm run dev`. Set JWT_EXPIRES_IN to `15m` in existing environments. MongoDB creates the sessions collection and indexes automatically with default Mongoose settings. No manual data migration is needed. Existing users must log in again to obtain a refresh cookie.

- `POST /api/v1/auth/login` accepts email and password. It returns data.token and data.user and sets a seven-day HttpOnly SameSite=Strict cookie. Production requires HTTPS.
- `POST /api/v1/auth/refresh` takes no body and returns the same data with a new access token and rotated cookie. Serialize refresh requests. Reusing any previous cookie revokes that login.
- `POST /api/v1/auth/logout` takes no body, clears the cookie and returns 204. Discard the access token on the client. Issued JWTs remain valid until expiry.

Use same-site browser clients with `credentials: "include"` on all three calls and configure CORS_ORIGIN to the exact frontend origin. For refresh and logout without an Origin header, send `X-PulseStack: 1` and use a cookie jar. See [OpenAPI](openapi.yaml).

Run `npm test` with local MongoDB. Tests clear test collections. Leave TEST_MONGODB_URI unset for separate databases per suite.

## Overview

Backend service for **PulseStack**, built with Node.js, Express, TypeScript (ESM), MongoDB, Mongoose, Zod, and bcrypt.

---

## Endpoint

- **Method:** `POST`
- **Path:** `/api/v1/auth/register`
- **Content-Type:** `application/json`

### Request Body

```json
{
  "name": "Arun Gupta",
  "email": "arun@example.com",
  "password": "StrongPassword123"
}
```

> `confirmPassword` is validated exclusively in the frontend UI and is rejected if sent to this endpoint.

---

## Validation Rules

Validated via [`registerSchema`](src/validators/auth.validator.ts) and [`validate`](src/middlewares/validate.middleware.ts):

- **Unexpected fields:** Rejected (`400 Bad Request`) via strict object schema validation.
- **`name`:** Required string, trimmed, 2–100 characters. Unicode, spaces, and punctuation allowed; whitespace-only rejected.
- **`email`:** Required string, trimmed, normalized to lowercase, valid email format, max 254 characters.
- **`password`:** Required string, minimum 8 characters, maximum 72 UTF-8 bytes (`Buffer.byteLength`), never trimmed or normalized, no arbitrary character-class composition rules.

---

## Responses

### `201 Created` — Registration Successful

```json
{
  "success": true,
  "message": "User registered successfully",
  "data": {
    "user": {
      "id": "generated-user-id",
      "name": "Arun Gupta",
      "email": "arun@example.com",
      "avatarUrl": null,
      "createdAt": "ISO-8601-timestamp",
      "updatedAt": "ISO-8601-timestamp"
    }
  }
}
```

### `400 Bad Request` — Validation Failed / Malformed JSON

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "password",
      "message": "Password must contain at least 8 characters"
    }
  ]
}
```

### `409 Conflict` — Duplicate Email

```json
{
  "success": false,
  "message": "Email is already registered"
}
```

### `429 Too Many Requests` — Rate Limit Exceeded

```json
{
  "success": false,
  "message": "Too many registration attempts. Please try again later."
}
```

### `500 Internal Server Error`

```json
{
  "success": false,
  "message": "Internal server error"
}
```

---

## Security Considerations

- **Password hashing:** Uses `bcrypt` with 12 salt rounds. Plaintext passwords are never stored or logged.
- **Data exposure:** `passwordHash` has `select: false` on the Mongoose schema and is stripped in both `toJSON`/`toObject` transforms and service DTO projection.
- **Mass assignment prevention:** Strict Zod validation rejects unknown fields (`role`, `workspaceId`, etc.) and the service passes explicit fields to `User.create`.
- **Race conditions:** Enforced at both application level (`User.exists`) and database level (unique index on `email` + `E11000` handling).
- **Rate limiting & payload bounds:** `express-rate-limit` protects `/api/v1/auth/register` (default 20 requests / 15 min per IP), and `express.json({ limit: "16kb" })` caps JSON request size.
- **Proxy trust:** Configured via `TRUST_PROXY` (`app.set("trust proxy", ...)`).
- **Account-enumeration note:** Returning `409 Conflict` for duplicate emails is intentional for MVP UX; for hardened public deployments, consider generic responses combined with email verification flows.

---

## Environment Variables

See `.env.example`:

| Variable | Required | Default / Example | Description |
| --- | --- | --- | --- |
| `MONGODB_URI` | Yes | `mongodb://127.0.0.1:27017/pulsestack` | MongoDB connection string |
| `PORT` | No | `5000` | HTTP server port |
| `NODE_ENV` | No | `development` | Environment (`development` / `production`) |
| `CORS_ORIGIN` | No | `http://localhost:5173` | Allowed CORS origin |
| `TRUST_PROXY` | No | `false` | Express reverse-proxy setting (`false`, `true`, `1`, etc.) |
| `AUTH_RATE_LIMIT_WINDOW_MS` | No | `900000` | Rate-limit window in milliseconds |
| `AUTH_RATE_LIMIT_MAX` | No | `20` | Max registration requests per window per IP |

---

## Postman Testing

1. **Method & URL:** `POST http://localhost:5000/api/v1/auth/register`
2. **Header:** `Content-Type: application/json`
3. **Body (raw JSON):**
   ```json
   {
     "name": "Arun Gupta",
     "email": "arun@example.com",
     "password": "StrongPassword123"
   }
   ```
4. **Tests to try:**
   - Send valid payload -> `201 Created`
   - Resend with `ARUN@example.com` -> `409 Conflict`
   - Send short password (`"short123"`) -> `400 Bad Request`
   - Send extra field (`"role": "owner"`) -> `400 Bad Request`

---

## Get Current User Endpoint (`GET /api/v1/auth/me`)

- **Method:** `GET`
- **Path:** `/api/v1/auth/me`
- **Authentication:** Required (`Authorization: Bearer <accessToken>`)
- **Response Headers:** `Cache-Control: no-store`

### Successful Response — `200 OK`

```json
{
  "success": true,
  "message": "User fetched successfully",
  "data": {
    "user": {
      "id": "user-id",
      "name": "Arun Gupta",
      "email": "arun@example.com",
      "avatarUrl": null,
      "createdAt": "ISO-8601-timestamp",
      "updatedAt": "ISO-8601-timestamp"
    }
  }
}
```

### Authentication Error Responses — `401 Unauthorized`

| Code | Cause |
| --- | --- |
| `AUTH_TOKEN_MISSING` | Missing or non-Bearer `Authorization` header |
| `AUTH_TOKEN_EXPIRED` | Access token `exp` has passed |
| `AUTH_INVALID_TOKEN_TYPE` | Refresh token presented where an access token is required |
| `AUTH_TOKEN_INVALID` | Invalid signature, unsupported algorithm, tampered payload, or malformed `sub` |
| `AUTH_USER_NOT_FOUND` | Token is valid, but the user account no longer exists |

### Reusable `authenticate` Middleware

[`authenticate`](src/middlewares/auth.middleware.ts) extracts the Bearer token, verifies the `HS256` signature and `tokenType: "access"` claim, loads the current user document from MongoDB, and attaches a safe [`PublicUserDto`](src/models/user.model.ts) to `req.user` (without `passwordHash`).

### Postman Testing (`GET /api/v1/auth/me`)

1. Sign in via `POST http://localhost:5000/api/v1/auth/login` and copy `data.token`.
2. Send `GET http://localhost:5000/api/v1/auth/me` with header `Authorization: Bearer <token>`.
3. Verify `200 OK`, `Cache-Control: no-store`, and `data.user` fields (without `passwordHash`).

## Internal HTTP checks

A worker can call [executeHttpCheck](src/services/http-check.service.ts) once for an enabled monitor.
The caller owns scheduling, checking the latest enabled flag and configuration version, storing results and updating health state.
This service exposes no public route and performs no database writes.

```ts
import { executeHttpCheck } from "./services/http-check.service.js";

const result = await executeHttpCheck({
  url: "https://example.org/health",
  method: "GET",
  timeoutMs: 5000,
  expectedStatusMin: 200,
  expectedStatusMax: 299,
});
```

The result includes `success`, `statusCode`, `responseTimeMs`, `checkedAt` (start time),
`errorType` and `errorMessage`. A completed response outside the inclusive range retains
its status and returns `UNEXPECTED_STATUS`. Transport and policy failures return a null
status and a sanitized [failure category](src/constants/http-check.ts). No response body is stored.

- Each check and redirect validates the URL and all A and AAAA answers. The client connects directly to the first approved address, preferring IPv4, and preserves the original Host and TLS identity. It does not retry other addresses.
- The existing public URL rules apply to every hop, including ports 80 and 443 and the restriction on credentials, queries and fragments. Up to three redirects are followed for 301, 302, 303, 307 and 308. HTTPS downgrades are blocked.
- The configured 1–10 second deadline includes DNS, connections, redirects and body reads. Header size is capped at 16 KiB. GET discards streamed bytes and fails above 1 MiB. HEAD ignores the advertised GET body size.
- In deployment, also restrict worker network egress to prevent access to internal services through environment-specific routing.

Run `npm run test:http-check` for the isolated HTTP checks. These tests use stubbed DNS and local HTTP fixtures. Run `npm test` with a dedicated local MongoDB instance for the complete suite.

## Backend architecture

Use `src/routes` for endpoint registration and middleware order. Put Zod schemas in `src/validators` and translate HTTP requests and responses in `src/controllers`. Keep authorization and database writes in `src/services`. Scope each workspace write by workspace ID and the actor's current membership. Models define persistence and indexes. Shared database helpers belong in `src/utils`, independent of Express.

Use `src/constants` for paths, role names, monitor states, quotas, messages and database field paths. Keep the OpenAPI contract and integration tests in sync with endpoint changes. The frontend owns the presentation layer and its ViewModels.

Run `npm run check` for TypeScript, unused declarations, inline application strings and service dependencies. Run `npm run build` and `npm test` with an isolated test database before merging.
