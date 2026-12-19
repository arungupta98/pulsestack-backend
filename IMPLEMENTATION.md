# PulseStack implementation guide

PulseStack lets a user create an account, sign in, and view a verified account overview in the browser. API clients can renew a session, sign out on the server, create and list workspaces, read a workspace and rename one they own.

## What runs where

| Component | What it does | Where to start reading |
| --- | --- | --- |
| [Frontend](https://github.com/arungupta98/pulsestack-frontend) | React and TypeScript render the account forms and signed-in overview. Vite serves and bundles the app. | `src/App.tsx`, `src/pages/` |
| [Backend](https://github.com/arungupta98/pulsestack-backend) | Express routes requests, Zod checks inputs, and TypeScript services apply account and workspace rules. | [Server startup](src/index.ts), [Express app](src/app.ts) |
| MongoDB | Mongoose stores users, login sessions and workspaces. Database indexes enforce unique email addresses and workspace ownership limits. | [Models](src/models) |

The backend exposes **eleven HTTP operations** across nine paths. The browser uses the health check, registration, login and current-user operations. The workspace overview in the browser displays account information. The workspace creation and listing examples below use the API directly.

## How a user moves through the browser

1. **Open the app.** React reads the current URL and checks the API once on mount. The status pill shows checking, connected or offline. A successful liveness request means the HTTP process responded. It does not test a database query.
2. **Create an account at `/register`.** The form trims the name and email, checks their lengths and email format, and compares the password with its confirmation. Only name, email and password go over the network. After registration succeeds, the page sends a separate login request. This is why a new user lands on the same screen as an existing user.
3. **Sign in at `/login`.** The form submits the email and password. The shared client in `src/lib/api.ts` reads the JSON response, returns its data and turns network or HTTP failures into an ApiError. The app saves the returned access token under `pulsestack_auth_token` in localStorage and keeps the profile in React state.
4. **View the overview at `/`.** The page shows the name, email, user ID, locally formatted account creation time and API status. Desktop users see a sidebar. A mobile header provides the status and sign-out controls on small screens.
5. **Reload or sign out.** On reload the app displays a loading state while it sends the stored token to `/auth/me`. A successful response restores the profile. A failed request clears local authentication. The browser's sign-out button clears local storage and React state and navigates to login. Server-side session revocation is a separate API operation described below.

The browser uses the Fetch API's default credential behavior. With separate frontend and API ports, its login flow relies on the JSON access token. A client using the refresh cookie across origins must explicitly include credentials on login, refresh and logout.

## HTTP reference

The default backend origin is `http://localhost:5000`. Paths in this table include their full prefix.

| Method and path | Input | Successful result |
| --- | --- | --- |
| GET / | None | 200 with service name and running status |
| GET /api/v1/health/live | None | 200 with status and an ISO timestamp |
| POST /api/v1/auth/register | Name, email, password | 201 with the public user profile |
| POST /api/v1/auth/login | Email, password | 200 with user, access token and a refresh cookie |
| GET /api/v1/auth/me | Bearer token | 200 with the latest profile from MongoDB |
| POST /api/v1/auth/refresh | Refresh cookie and origin check | 200 with user, fresh access token and replacement cookie |
| POST /api/v1/auth/logout | Origin check and optional refresh cookie | 204 with a cookie deletion header and no body |
| POST /api/v1/workspaces | Bearer token and name | 201 with the workspace and caller's owner role |
| GET /api/v1/workspaces | Bearer token | 200 with a newest-first array of memberships shown as workspace summaries |
| GET /api/v1/workspaces/:wid | Bearer token and workspace ID | 200 with the workspace and the caller's role |
| PATCH /api/v1/workspaces/:wid | Owner's Bearer token, workspace ID and name | 200 with the renamed workspace |

### From an HTTP request to MongoDB

[Server startup](src/index.ts) loads environment variables, connects to MongoDB, initializes the user model and starts listening. On termination it closes the HTTP server and database connection. [Express](src/app.ts) configures proxy trust, credentialed CORS for the configured origin, and a 16 KB JSON limit. Routers select the operation. Middleware verifies identity or validates fields before a service reads or writes records. Responses expose selected fields. [Error middleware](src/middlewares/error.middleware.ts) handles operational errors and unexpected failures.

### Registration and login

[Validation rules](src/validators/auth.validator.ts) reject extra fields. A trimmed name must be 2–100 characters long. The server trims and lowercases email addresses, validates their format and limits them to 254 characters. Passwords keep their spaces and case. Registration accepts at least eight characters and at most 72 UTF-8 bytes. A multi-byte character can occupy more than one byte.

[The auth service](src/services/auth.service.ts) checks whether the email exists and hashes the password with bcrypt at cost 12. A unique database index also catches simultaneous signups with the same email. The public profile contains id, name, email, avatarUrl, createdAt and updatedAt. The password hash stays on the server.

Login selects the stored hash for comparison. An unknown email and a wrong password produce the same 401 response. A successful login signs an HS256 access JWT with a user ID, email, token type, unique token ID and expiry. The default lifetime is 15 minutes. An explicit JWT_EXPIRES_IN value overrides that default.

[Authentication middleware](src/middlewares/auth.middleware.ts) reads the Authorization header, checks the signature, algorithm, expiry, token type and subject, and loads the user by ID. A deleted account fails authentication. A profile edit appears on the next request because the response uses the database record.

### Refresh and logout

Each login creates its own [session document](src/models/session.model.ts). The server generates a random 32-byte value, sends it as the `ps_refresh` cookie and stores its SHA-256 digest. The cookie is HttpOnly, SameSite=Strict and scoped to `/api/v1/auth`. Production enables Secure. Sessions expire seven days after login. A TTL index cleans up old rows, and the refresh query checks expiry immediately.

[Rotation](src/services/session.service.ts) matches an active, unexpired digest and replaces it in one database update. The old digest joins the used list. Presenting a used cookie revokes that login, including its newest cookie. Two simultaneous refreshes can therefore invalidate the session even if one succeeds. Clients should share one refresh request at a time.

Logout revokes the matching session and clears the cookie. Repeating logout returns 204. Other logins remain independent. An already issued access JWT remains usable until it expires, so clients should discard it when signing out.

For refresh and logout, the browser Origin must match CORS_ORIGIN exactly. Non-browser clients without Origin send `X-PulseStack: 1`. Both calls use an empty body.

### Workspace creation and visibility

A workspace groups people under a shared name. The [router](src/routes/workspace.routes.ts) accepts only a trimmed name of 2–100 characters. The authenticated user supplies the identity through their verified token. Sending ownerId, role or members in the request body produces a validation error.

The [workspace model](src/models/workspace.model.ts) embeds membership records inside each workspace. Creation writes the owner ID, owner membership, name, timestamps and an internal slot together. A single MongoDB insert keeps the workspace and its first member consistent on a standalone database.

The [service](src/services/workspace.service.ts) tries ownership slots 1 through 3. A unique index on ownerId and ownerSlot lets just one request claim each slot. A duplicate key causes the service to try the next slot. When all three are occupied, the server returns 409 with code WORKSPACE_LIMIT_REACHED.

Listing filters by the authenticated user's membership and orders by creation time, then ID, descending. Each result includes only id, name, the caller's role and timestamps. An account with no memberships receives an empty array. For example, if Alice owns a workspace and Bob is a viewer, they see the same workspace ID with different roles. Bob can still own three workspaces of his own. An unrelated account sees neither the workspace nor its members.

### Read and rename a workspace

Use the id from a creation or list response in place of `:wid`. Both operations require a 24-character hexadecimal MongoDB ID. An invalid ID returns 400. Successful responses use `data.workspace` with id, name, role, createdAt and updatedAt. The server sends `Cache-Control: no-store`.

| Caller | Read details | Rename |
| --- | --- | --- |
| Owner | 200 | 200 |
| Admin or viewer | 200 | 403 |
| Signed-in non-member | 404 | 404 |
| No valid access token | 401 | 401 |

The read query matches both the workspace ID and the caller's membership. A missing workspace and a workspace outside the caller's membership return the same 404 response.

To rename a workspace, send `{"name":"Production sites"}`. The server trims the name, enforces the same 2–100 character rule as creation and rejects extra fields. MongoDB checks the owner ID and the caller's owner membership in the same operation that updates the name. This prevents a permission change between a separate authorization check and the write. The workspace ID and memberships stay the same. Members see the new name on their next read.

## Try the complete API flow in PowerShell

Use a local development database. Run `npm ci` in each repository and create each local `.env` from its example on first setup. Configure MONGODB_URI, a private random JWT_SECRET and the exact CORS_ORIGIN in the backend. Set VITE_API_URL in the frontend to the backend origin. Start MongoDB, then run `npm run dev` in each repository in separate terminals. The default browser origin is `http://localhost:5173`.

This example creates one test account and one workspace. PowerShell keeps the refresh cookie in a web session and the access token in a separate header. The password is generated for this local demonstration.

```powershell
$api = 'http://localhost:5000/api/v1'
$email = "demo-$([guid]::NewGuid())@example.com"
$password = [guid]::NewGuid().ToString()
$signup = @{ name = 'Demo User'; email = $email; password = $password } | ConvertTo-Json
Invoke-RestMethod "$api/auth/register" -Method Post -ContentType 'application/json' -Body $signup

$login = @{ email = $email; password = $password } | ConvertTo-Json
$session = Invoke-RestMethod "$api/auth/login" -Method Post -ContentType 'application/json' -Body $login -SessionVariable jar
$auth = @{ Authorization = "Bearer $($session.data.token)" }
Invoke-RestMethod "$api/auth/me" -Headers $auth

$created = Invoke-RestMethod "$api/workspaces" -Method Post -Headers $auth -ContentType 'application/json' -Body '{"name":"Client sites"}'
$created.data.workspace
(Invoke-RestMethod "$api/workspaces" -Headers $auth).data.workspaces

$workspaceUrl = "$api/workspaces/$($created.data.workspace.id)"
(Invoke-RestMethod $workspaceUrl -Headers $auth).data.workspace
$renamed = Invoke-RestMethod $workspaceUrl -Method Patch -Headers $auth -ContentType 'application/json' -Body '{"name":"Production sites"}'
$renamed.data.workspace

$client = @{ 'X-PulseStack' = '1' }
$renewed = Invoke-RestMethod "$api/auth/refresh" -Method Post -WebSession $jar -Headers $client
Invoke-RestMethod "$api/auth/logout" -Method Post -WebSession $jar -Headers $client
```

The created workspace and the corresponding list entry have the same ID and owner role. Refresh replaces the cookie in the jar. Logout returns an empty response.

## Reading errors and test results

| Status | Meaning in this application |
| --- | --- |
| 400 | Malformed JSON, invalid input or an unexpected field. Validation errors identify the field. |
| 401 | Incorrect credentials, invalid access token, missing user or unusable refresh session. |
| 403 | A member without ownership tried to rename a workspace, or refresh or logout failed the origin or client-header check. |
| 404 | The workspace is missing or inaccessible, or no route matched the requested path. |
| 409 | Email already registered or three ownership slots already occupied. |
| 413 | JSON request exceeded the body limit. |
| 429 | The per-IP auth rate limit was reached. Registration and login share a limiter. Refresh uses its own limiter. Defaults are 20 requests per 15 minutes. |
| 500 | Unexpected server error. The client receives a generic message. |

The backend's `npm test` run passed **41 tests** against local MongoDB. The [test files](tests) exercise registration, credential checks, JWT verification, profile updates, token rotation, cookie reuse, logout, workspace validation, membership visibility, owner-only renaming, cross-account isolation and concurrent creation. Six simultaneous creates for one owner produced three successful responses and three conflicts. The backend TypeScript build and the frontend TypeScript/Vite build both passed.

Run `npm test` in the backend with TEST_MONGODB_URI unset to use separate local test databases. Test suites clear their test collections. Run `npm run build` in each repository to compile the application. Each repository tracks its own main branch. Local environment files, installed packages and build output stay outside the commits.
