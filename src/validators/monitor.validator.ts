import { VALIDATION_LIMITS } from "../constants/index.js";
import {
  MONITOR_METHODS,
  MONITOR_INTERVALS,
  MAX_URL_LENGTH,
  MONITOR_MESSAGE,
  STATUS_FIELD,
} from "../constants/monitor.js";
import { z } from "zod";

const status = z.number().int().min(100).max(599);
const threshold = z.number().int().min(1).max(10);
const fields = z.strictObject({
  name: z.string().trim().min(VALIDATION_LIMITS.MIN_NAME_LENGTH).max(VALIDATION_LIMITS.MAX_NAME_LENGTH),
  url: z.string().trim().min(1).max(MAX_URL_LENGTH),
  method: z.enum(MONITOR_METHODS),
  intervalSec: z.literal(MONITOR_INTERVALS),
  timeoutMs: z.number().int().min(1000).max(10000),
  expectedStatusMin: status,
  expectedStatusMax: status,
  failureThreshold: threshold,
  recoveryThreshold: threshold,
});

export const monitorPatchSchema = fields.partial().refine((input) => Object.keys(input).length > 0, {
  message: MONITOR_MESSAGE.EMPTY_PATCH,
});
export type MonitorPatch = z.infer<typeof monitorPatchSchema>;

export const monitorSchema = fields
  .extend({
    method: fields.shape.method.default(MONITOR_METHODS[0]),
    intervalSec: fields.shape.intervalSec.default(MONITOR_INTERVALS[0]),
    timeoutMs: fields.shape.timeoutMs.default(5000),
    expectedStatusMin: fields.shape.expectedStatusMin.default(200),
    expectedStatusMax: fields.shape.expectedStatusMax.default(299),
    failureThreshold: fields.shape.failureThreshold.default(2),
    recoveryThreshold: fields.shape.recoveryThreshold.default(1),
    enabled: z.boolean().default(true),
  })
  .refine((input) => input.expectedStatusMin <= input.expectedStatusMax, {
    message: MONITOR_MESSAGE.INVALID_RANGE,
    path: [STATUS_FIELD.MAX],
  });
export type MonitorInput = z.infer<typeof monitorSchema>;
