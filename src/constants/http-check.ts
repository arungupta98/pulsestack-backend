export const CHECK_POLICY = {
  MAX_REDIRECTS: 3,
  REDIRECT_CODES: [301, 302, 303, 307, 308] as readonly number[],
  MAX_BODY_BYTES: 1024 * 1024,
  MAX_HEADER_BYTES: 16 * 1024,
  MIN_TIMEOUT_MS: 1000,
  MAX_TIMEOUT_MS: 10000,
  HTTPS: "https:",
  USER_AGENT: "PulseStack/1.0",
} as const;

export const CHECK_ERROR = {
  INVALID_CONFIG: "INVALID_CONFIG",
  BLOCKED_URL: "BLOCKED_URL",
  DNS_ERROR: "DNS_ERROR",
  REDIRECT_ERROR: "REDIRECT_ERROR",
  TIMEOUT: "TIMEOUT",
  TLS_ERROR: "TLS_ERROR",
  NETWORK_ERROR: "NETWORK_ERROR",
  RESPONSE_TOO_LARGE: "RESPONSE_TOO_LARGE",
  UNEXPECTED_STATUS: "UNEXPECTED_STATUS",
} as const;

export type CheckError = (typeof CHECK_ERROR)[keyof typeof CHECK_ERROR];

export const CHECK_MESSAGE: Record<CheckError, string> = {
  INVALID_CONFIG: "Invalid HTTP check settings.",
  BLOCKED_URL: "The destination is not allowed.",
  DNS_ERROR: "Unable to resolve the destination.",
  REDIRECT_ERROR: "Invalid redirect or redirect limit exceeded.",
  TIMEOUT: "The check exceeded its time limit.",
  TLS_ERROR: "TLS negotiation or certificate verification failed.",
  NETWORK_ERROR: "The connection failed or the response was incomplete.",
  RESPONSE_TOO_LARGE: "The response exceeds the size limit.",
  UNEXPECTED_STATUS: "HTTP status is outside the configured range.",
};

export const TRANSPORT = {
  ERROR: "error",
  UPGRADE: "upgrade",
  USER_AGENT: "User-Agent",
  CONTENT_LENGTH: "content-length",
  HEADER_OVERFLOW: "HPE_HEADER_OVERFLOW",
  TIMED_OUT: "ETIMEDOUT",
  TLS_CODE: /^(?:ERR_TLS_|ERR_SSL_|CERT_|DEPTH_|SELF_SIGNED_|UNABLE_TO_|ERR_OSSL_)/,
} as const;
