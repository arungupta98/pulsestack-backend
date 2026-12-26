export const MONITOR_METHODS = ["GET", "HEAD"] as const;
export const MONITOR_INTERVALS = [60, 300, 600] as const;
export const MONITOR_STATE = { UNKNOWN: "UNKNOWN", PAUSED: "PAUSED" } as const;
export const MONITOR_ACTION = { PAUSE: "pause", RESUME: "resume" } as const;
export type MonitorAction = (typeof MONITOR_ACTION)[keyof typeof MONITOR_ACTION];
export const MONITOR_LIMIT = 10;
export const MONITOR_RATE = { WINDOW_MS: 60_000, MAX: 60 } as const;
export const MONITOR_LIMIT_CODE = "MONITOR_LIMIT_REACHED";
export const MAX_URL_LENGTH = 2048;

export const MONITOR_MESSAGE = {
  INVALID_ID: "Invalid monitor ID",
  NOT_FOUND: "Monitor not found",
  CREATE_DENIED: "Only owners and admins can create monitors",
  UPDATE_DENIED: "Only owners and admins can update monitors",
  DELETE_DENIED: "Only owners and admins can delete monitors",
  stateDenied: (action: MonitorAction) => `Only owners and admins can ${action} monitors`,
  LIMIT: `This workspace already has ${MONITOR_LIMIT} monitors.`,
  RATE_LIMIT: "Too many monitor requests. Try again in a minute.",
  EMPTY_PATCH: "Provide at least one monitor setting",
  INVALID_RANGE: "Minimum status cannot exceed maximum status",
  CONFLICT: "Monitor changed. Reload and try again.",
  INVALID_URL: "Use a public HTTP or HTTPS URL on port 80 or 443 without credentials, query or fragment.",
  DNS_FAILED: "Unable to resolve the public hostname. Check the URL and try again.",
} as const;

export const STATUS_FIELD = { MIN: "expectedStatusMin", MAX: "expectedStatusMax" } as const;
