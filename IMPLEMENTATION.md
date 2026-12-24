# PulseStack implementation guide

PulseStack lets users create an account, sign in, create and switch workspaces, inspect details, rename workspaces they own, view team members, manage memberships as an owner and sign out.

## What runs where

| Component                                                      | What it does                                                                                                                          | Where to start reading                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| [Frontend](https://github.com/arungupta98/pulsestack-frontend) | React and TypeScript render account forms, the workspace overview, switcher and general settings. Vite serves and bundles the app.    | `src/App.tsx`, `src/pages/`                               |
| [Backend](https://github.com/arungupta98/pulsestack-backend)   | Express routes requests, Zod checks inputs, and TypeScript services apply account and workspace rules.                                | [Server startup](src/index.ts), [Express app](src/app.ts) |
| MongoDB                                                        | Mongoose stores users, login sessions and workspaces. Database indexes enforce unique email addresses and workspace ownership limits. | [Models](src/models)                                      |

The backend exposes **twenty-two HTTP operations** across fifteen paths. The browser uses the health check, all five authentication operations and all eight workspace and membership operations. The root endpoint reports service status.

## How a user moves through the browser

1. **Open the app.** React reads the current URL and checks the API once on mount. The status pill shows checking, connected or offline. A successful liveness request means the HTTP process responded. It does not test a database query.
2. **Create an account at `/register`.** The form trims the name and email, checks their lengths and email format, and compares the password with its confirmation. Only name, email and password go over the network. After registration succeeds, the page sends a separate login request. This is why a new user lands on the same screen as an existing user.
3. **Sign in at `/login`.** The API client includes credentials so the browser can accept the HttpOnly refresh cookie. The access token lives in memory. A localStorage flag indicates whether to attempt session recovery. A legacy stored token moves into memory on the first visit after an upgrade. An older login without a refresh cookie can require a fresh sign-in.
4. **Create a workspace.** Overview requests the caller's memberships. An empty list opens a first-workspace form. Enter a 2–100 character name and choose Create workspace. The new workspace becomes active immediately. The ownership counter disables creation at three owned workspaces.
5. **Switch workspaces.** Choose an Overview row or use the sidebar selector. On mobile, open the header menu. The app fetches the selected workspace and displays its name, your role, creation date and ID. The tab remembers the selected ID in sessionStorage under a user-specific key. On reload the client checks this ID against the latest membership list and falls back to the newest accessible workspace.
6. **Rename a workspace.** Open Settings, edit Workspace name and choose Save changes. The response updates the selector, list and details. Admins and viewers get a read-only field. The server checks ownership on every rename.
7. **Restore a session.** On reload, the client exchanges its refresh cookie for a new access token and loads the profile from `/auth/me`. A workspace request returning 401 can refresh and retry once. A shared promise combines simultaneous refresh attempts. Browsers supporting Web Locks serialize refresh and logout across tabs.
8. **Sign out.** The sidebar or mobile menu sends a logout request. After the server clears the cookie, the client clears its access token and session flag and returns to login. Other tabs listen for removal of the session flag.

The desktop sidebar, mobile navigation, empty state and name form follow the supplied Stitch workspace designs. Workspace names, roles and counts come from MongoDB. The empty state uses the settings input to create a first workspace.

## HTTP reference

The default backend origin is `http://localhost:5000`. Paths in this table include their full prefix.

| Method and path                             | Input                                                | Successful result                                                         |
| ------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------- |
| GET /                                       | None                                                 | 200 with service name and running status                                  |
| GET /api/v1/health/live                     | None                                                 | 200 with status and an ISO timestamp                                      |
| POST /api/v1/auth/register                  | Name, email, password                                | 201 with the public user profile                                          |
| POST /api/v1/auth/login                     | Email, password                                      | 200 with user, access token and a refresh cookie                          |
| POST /api/v1/workspaces/:wid/monitors/:mid/resume | Owner or admin token and both IDs | 200 with the enabled monitor in data.monitor |
| POST /api/v1/workspaces/:wid/monitors/:mid/pause | Owner or admin token and both IDs | 200 with the paused monitor in data.monitor |
| DELETE /api/v1/workspaces/:wid/monitors/:mid | Owner or admin token and both IDs | 204 with an empty body |
| PATCH /api/v1/workspaces/:wid/monitors/:mid | Owner or admin token, both IDs and changed settings | 200 with the updated data.monitor |
| GET /api/v1/workspaces/:wid/monitors/:mid   | Member’s Bearer token, workspace ID and monitor ID   | 200 with data.monitor                                                     |
| GET /api/v1/auth/me                         | Bearer token                                         | 200 with the latest profile from MongoDB                                  |
| POST /api/v1/auth/refresh                   | Refresh cookie and origin check                      | 200 with user, fresh access token and replacement cookie                  |
| POST /api/v1/auth/logout                    | Origin check and optional refresh cookie             | 204 with a cookie deletion header and no body                             |
| PATCH /api/v1/workspaces/:wid/members/:uid  | Owner's Bearer token, workspace ID, user ID and role | 200 with the user ID and new role in data.member                          |
| DELETE /api/v1/workspaces/:wid/members/:uid | Owner's Bearer token, workspace ID and user ID       | 204 with an empty body                                                    |
| GET /api/v1/workspaces/:wid/members         | Member's Bearer token and workspace ID               | 200 with the team roster in data.members                                  |
| POST /api/v1/workspaces/:wid/members        | Owner's Bearer token, workspace ID, email and role   | 201 with the new membership in data.member                                |
| POST /api/v1/workspaces                     | Bearer token and name                                | 201 with the workspace and caller's owner role                            |
| GET /api/v1/workspaces                      | Bearer token                                         | 200 with a newest-first array of memberships shown as workspace summaries |
| GET /api/v1/workspaces/:wid                 | Bearer token and workspace ID                        | 200 with the workspace and the caller's role                              |
| PATCH /api/v1/workspaces/:wid               | Owner's Bearer token, workspace ID and name          | 200 with the renamed workspace                                            |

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

| Caller                | Read details | Rename |
| --------------------- | ------------ | ------ |
| Owner                 | 200          | 200    |
| Admin or viewer       | 200          | 403    |
| Signed-in non-member  | 404          | 404    |
| No valid access token | 401          | 401    |

The read query matches both the workspace ID and the caller's membership. A missing workspace and a workspace outside the caller's membership return the same 404 response.

To rename a workspace, send `{"name":"Production sites"}`. The server trims the name, enforces the same 2–100 character rule as creation and rejects extra fields. MongoDB checks the owner ID and the caller's owner membership in the same operation that updates the name. This prevents a permission change between a separate authorization check and the write. The workspace ID and memberships stay the same. Members see the new name on their next read.

### View and add team members

Open **Settings → Team** to see the workspace name, seats used and the member list. The owner occupies the first of five seats. Every workspace member can read the roster. The [member service](src/services/member.service.ts) verifies membership before loading names and email addresses. Each entry contains only id, name, email and role. A deleted account appears as “Deleted account” with a null email.

Owners can choose **Add member**, enter an existing account's email, select Viewer or Admin and press **Add**. Viewer is the initial selection. The client sends a request like this one.

```http
POST /api/v1/workspaces/507f1f77bcf86cd799439011/members
Authorization: Bearer <access-token>
Content-Type: application/json

{"email":"teammate@example.org","role":"viewer"}
```

The server trims and lowercases the email, checks ownership before looking up the account and rejects unknown fields. It adds the membership immediately without sending an email. The added user sees the workspace when they next load their workspace list. The Team panel refreshes the list after a successful add and disables the button when all five seats are occupied.

MongoDB checks the workspace ID, owner ID, owner role, absence of the target user and availability of the fifth seat in one conditional update. Racing requests cannot add the same person twice or exceed five members. A duplicate returns 409 ALREADY_MEMBER. A full workspace returns 409 MEMBER_LIMIT_REACHED. An unregistered email returns 404 to the owner. Admins and viewers receive 403 when attempting to add someone. Non-members receive 404 for either operation.

### Change a role or remove a member

Open **Settings → Team** as the owner. The role selector saves immediately when you choose Admin or Viewer. **Remove** opens a confirmation dialog identifying the account and workspace. Cancel closes the dialog without sending a request. Confirming removes the membership and frees a seat. The user's account and other workspaces stay intact. The owner's row is protected. Admins and viewers see a read-only roster.

Both endpoints use the workspace ID and the target user's id from the roster. To change a role, send `{"role":"admin"}` or `{"role":"viewer"}` with PATCH. Repeating the same role returns 200. DELETE needs no body. The Team panel refreshes its roster after either operation.

MongoDB checks that the caller owns the workspace, has the owner membership and targets a non-owner in that workspace during the same update. PATCH uses an array filter to change only the selected membership. DELETE removes that entry. Each workspace request checks membership again, so a removed user receives 404 on their next request even with a valid login. Already displayed data can remain on screen until the client reloads.

Invalid IDs and unsupported roles return 400. An authenticated non-owner member receives 403. An inaccessible workspace or missing target returns 404. Targeting the owner as the owner returns 409 with code OWNER_PROTECTED.

### Manage monitors

Any workspace member (`owner`, `admin`, or `viewer`) can list monitors (`GET /api/v1/workspaces/:wid/monitors`). Only `owner` and `admin` roles can create monitors (`POST /api/v1/workspaces/:wid/monitors`), up to 10 monitors per workspace.

Any member can read one monitor with `GET /api/v1/workspaces/:wid/monitors/:mid`. The response contains the same fields as a list entry in `data.monitor`. Malformed IDs return 400. Missing monitors, monitors from another workspace and inaccessible workspaces all return 404.

Owners and admins can send a partial update such as `{"timeoutMs":3000}` to `PATCH /api/v1/workspaces/:wid/monitors/:mid`. The API validates changed URLs and checks the resulting status range against saved values. It rejects empty bodies, unknown fields, `enabled` and internal fields. A change increments `configVersion` once. Sending the same settings again leaves the version unchanged. If a concurrent change prevents the write, reload the monitor before retrying (409). Creation, updates, pauses, resumes and deletions share a limit of 60 requests per user per minute.

Owners and admins can pause a monitor with `POST /api/v1/workspaces/:wid/monitors/:mid/pause` and an empty body. The first pause sets `enabled` to false, sets `currentState` to `PAUSED` and increments `configVersion` once. Repeating the request returns the paused monitor with the same version. The last check timestamp and workspace quota stay unchanged.

Owners and admins can resume a paused monitor with `POST /api/v1/workspaces/:wid/monitors/:mid/resume` and an empty body. Resume sets `enabled` to true, resets `currentState` to `UNKNOWN` and increments `configVersion` once. It preserves `lastCheckAt`. An already enabled monitor keeps its current state and version. This endpoint updates the stored configuration only. Scheduling checks requires the worker integration.

Owners and admins can permanently remove a monitor with `DELETE /api/v1/workspaces/:wid/monitors/:mid`. The server returns 204 and frees one slot immediately. Repeating the request returns 404. Viewers receive 403 and non-members receive 404.

Monitor creation validates the payload with `monitorSchema` (`GET`/`HEAD` method, `intervalSec` of `60`/`300`/`600`, `timeoutMs` between `1000` and `10000`, `expectedStatusMin <= expectedStatusMax`, failure/recovery thresholds `1`–`10`, and `enabled` flag) and checks the target URL with `validatePublicUrl` to block private, loopback, link-local, or non-HTTP(S) addresses. New monitors start with `configVersion: 1` and `currentState` set to `UNKNOWN` when enabled or `PAUSED` when disabled.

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

| Status | Meaning in this application                                                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400    | Malformed JSON, invalid input or an unexpected field. Validation errors identify the field.                                                            |
| 401    | Incorrect credentials, invalid access token, missing user or unusable refresh session.                                                                 |
| 403    | A member without ownership tried to rename a workspace, or refresh or logout failed the origin or client-header check.                                 |
| 404    | The workspace is missing or inaccessible, or no route matched the requested path.                                                                      |
| 409    | Email already registered or three ownership slots already occupied.                                                                                    |
| 413    | JSON request exceeded the body limit.                                                                                                                  |
| 429    | The per-IP auth rate limit was reached. Registration and login share a limiter. Refresh uses its own limiter. Defaults are 20 requests per 15 minutes. |
| 500    | Unexpected server error. The client receives a generic message.                                                                                        |

The backend's `npm test` run passed **68 tests** against local MongoDB. The [test files](tests) exercise registration, credential checks, JWT verification, profile updates, token rotation, cookie reuse, logout, workspace validation, membership visibility, owner-only renaming, cross-account isolation concurrent creation, member permissions, duplicate additions and simultaneous requests for the final seat. Six simultaneous creates for one owner produced three successful responses and three conflicts. The backend TypeScript build and the frontend TypeScript/Vite build both passed.

A headless Chrome check against an isolated MongoDB database exercised registration, login, creation, switching, session recovery, selection after reload, the three-workspace limit, renaming and sign-out. A second account verified that a viewer could read the roster after being added and had no add control. The owner flow also exercised an unknown email, both role changes, cancellation, confirmed removal and adding the user again. The desktop viewport was 1440 × 900 and the mobile viewport was 390 × 844.

Run `npm test` in the backend with TEST_MONGODB_URI unset to use separate local test databases. Test suites clear their test collections. Run `npm run build` in each repository to compile the application. Each repository tracks its own main branch. Local environment files, installed packages and build output stay outside the commits.
