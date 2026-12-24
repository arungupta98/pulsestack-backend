export const APP_CONFIG = {
  TRUST_PROXY: "trust proxy",
  PRODUCTION: "production",
  DEFAULT_PORT: 5000,
  DEFAULT_CORS_ORIGIN: "http://localhost:5173",
  JSON_BODY_LIMIT: "16kb",
  SERVICE_NAME: "pulsestack-backend",
  STATUS_RUNNING: "running",
  HEALTH_OK: "ok",
  DEFAULT_RATE_LIMIT_WINDOW_MS: 15 * 60 * 1000,
  DEFAULT_RATE_LIMIT_MAX: 20,
  RATE_LIMIT_STANDARD_HEADERS: "draft-8",
} as const;

export const API_ROUTES = {
  WORKSPACES: "/api/v1/workspaces",
  ROOT: "/",
  HEALTH_LIVE: "/api/v1/health/live",
  AUTH_BASE: "/api/v1/auth",
  AUTH_REGISTER: "/register",
  AUTH_LOGIN: "/login",
  AUTH_REFRESH: "/refresh",
  AUTH_LOGOUT: "/logout",
  AUTH_ME: "/me",
} as const;

export const REQUEST_PART = { BODY: "body", PARAMS: "params", QUERY: "query" } as const;
export const PAYLOAD_TOO_LARGE = "entity.too.large";
export const UNRECOGNIZED_KEYS = "unrecognized_keys";

export const HTTP_HEADERS = {
  ORIGIN: "Origin",
  CLIENT: "X-PulseStack",
  CLIENT_VALUE: "1",
  BEARER_PREFIX: "Bearer ",
  CACHE_CONTROL: "Cache-Control",
  NO_STORE: "no-store",
} as const;

export const AUTH_CONFIG = {
  COOKIE: "ps_refresh",
  SAME_SITE: "strict",
  REFRESH_LIFETIME_MS: 7 * 24 * 60 * 60 * 1000,
  TOKEN_ENCODING: "hex",
  TOKEN_HASH: "sha256",
  BCRYPT_SALT_ROUNDS: 12,
  JWT_SIGNING_ALGORITHM: "HS256",
  DEFAULT_JWT_EXPIRES_IN: "15m",
  TOKEN_TYPE_ACCESS: "access",
  TOKEN_TYPE_REFRESH: "refresh",
} as const;

export const VALIDATION_LIMITS = {
  MIN_NAME_LENGTH: 2,
  MAX_NAME_LENGTH: 100,
  MAX_EMAIL_LENGTH: 254,
  MIN_PASSWORD_LENGTH: 8,
  BCRYPT_MAX_PASSWORD_BYTES: 72,
} as const;

export const ERROR_CODES = {
  AUTH_TOKEN_MISSING: "AUTH_TOKEN_MISSING",
  AUTH_TOKEN_EXPIRED: "AUTH_TOKEN_EXPIRED",
  AUTH_TOKEN_INVALID: "AUTH_TOKEN_INVALID",
  AUTH_INVALID_TOKEN_TYPE: "AUTH_INVALID_TOKEN_TYPE",
  AUTH_USER_NOT_FOUND: "AUTH_USER_NOT_FOUND",
} as const;

export const MESSAGES = {
  AUTH: {
    USER_REGISTERED: "User registered successfully",
    REFRESHED: "Session refreshed",
    UNTRUSTED_ORIGIN: "Untrusted request origin",
    SIGNED_IN: "Signed in successfully",
    USER_FETCHED: "User fetched successfully",
    EMAIL_ALREADY_REGISTERED: "Email is already registered",
    INVALID_CREDENTIALS: "Email or password is incorrect",
    AUTH_REQUIRED: "Authentication required",
    TOKEN_EXPIRED: "Access token has expired",
    TOKEN_INVALID: "Invalid authentication token",
    REFRESH_TOKEN_FORBIDDEN: "Refresh tokens cannot be used as access tokens",
    RATE_LIMIT_EXCEEDED: "Too many registration attempts. Please try again later.",
  },
  VALIDATION: {
    FAILED: "Validation failed",
    NAME_REQUIRED: "Name is required",
    NAME_STRING: "Name must be a string",
    NAME_MIN: `Name must be at least ${VALIDATION_LIMITS.MIN_NAME_LENGTH} characters`,
    NAME_MAX: `Name must not exceed ${VALIDATION_LIMITS.MAX_NAME_LENGTH} characters`,
    EMAIL_REQUIRED: "Email is required",
    EMAIL_STRING: "Email must be a string",
    EMAIL_MAX: `Email must not exceed ${VALIDATION_LIMITS.MAX_EMAIL_LENGTH} characters`,
    EMAIL_INVALID: "Invalid email address",
    PASSWORD_REQUIRED: "Password is required",
    PASSWORD_STRING: "Password must be a string",
    PASSWORD_MIN: `Password must contain at least ${VALIDATION_LIMITS.MIN_PASSWORD_LENGTH} characters`,
    PASSWORD_MAX_BYTES: `Password must not exceed ${VALIDATION_LIMITS.BCRYPT_MAX_PASSWORD_BYTES} bytes`,
    unexpectedField: (key: string): string => `Unexpected field '${key}' is not allowed`,
  },
  SYSTEM: {
    MONGODB_URI_REQUIRED: "MONGODB_URI environment variable is required",
    JWT_SECRET_REQUIRED: "JWT_SECRET environment variable is required",
    ROUTE_NOT_FOUND: "Route not found",
    INVALID_JSON: "Invalid JSON payload",
    PAYLOAD_TOO_LARGE: "Request payload too large",
    INTERNAL_SERVER_ERROR: "Internal server error",
    UNKNOWN_ERROR: "UnknownError",
    UNEXPECTED_ERROR: "An unexpected error occurred",
    formatError: (name: string, message: string) => `[Error] ${name}: ${message}`,
    listening: (port: number) => `PulseStack backend running on http://localhost:${port}`,
    STARTUP_FAILED: "Failed to start PulseStack backend:",
  },
} as const;

// Precomputed 12-round bcrypt hash used when a user is not found so timing stays uniform.
export const DUMMY_PASSWORD_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKxGhu6U3dN7P8b6W6y7L0aL6J4G1y2H6qK7a";
export const TEXT_ENCODING = "utf8";
export const SHUTDOWN_SIGNALS = ["SIGINT", "SIGTERM"] as const;
