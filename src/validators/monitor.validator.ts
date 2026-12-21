import { z } from "zod";

const status = z.number().int().min(100).max(599);
const threshold = z.number().int().min(1).max(10);
export const monitorSchema = z.strictObject({
  name: z.string().trim().min(2).max(100),
  url: z.string().trim().min(1).max(2048),
  method: z.enum(["GET", "HEAD"]).default("GET"),
  intervalSec: z.union([z.literal(60), z.literal(300), z.literal(600)]).default(60),
  timeoutMs: z.number().int().min(1000).max(10000).default(5000),
  expectedStatusMin: status.default(200),
  expectedStatusMax: status.default(299),
  failureThreshold: threshold.default(2),
  recoveryThreshold: threshold.default(1),
  enabled: z.boolean().default(true),
}).refine(input => input.expectedStatusMin <= input.expectedStatusMax, {
  message: "Minimum status cannot exceed maximum status", path: ["expectedStatusMax"],
});
export type MonitorInput = z.infer<typeof monitorSchema>;
