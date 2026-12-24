import { MONITOR_MESSAGE } from "../constants/monitor.js";
import { ASSIGNABLE_ROLES, WORKSPACE_MESSAGE } from "../constants/workspace.js";
import { z } from "zod";
import { emailSchema } from "./auth.validator.js";
import { VALIDATION_LIMITS } from "../constants/index.js";

const objectIdPattern = /^[a-fA-F0-9]{24}$/;
export const emptyBody = z.strictObject({});
export const memberSchema = z.strictObject({ email: emailSchema, role: z.enum(ASSIGNABLE_ROLES) });
export const nameSchema = z.strictObject({
  name: z.string().trim().min(VALIDATION_LIMITS.MIN_NAME_LENGTH).max(VALIDATION_LIMITS.MAX_NAME_LENGTH),
});
export const params = z.strictObject({
  wid: z.string().regex(objectIdPattern, WORKSPACE_MESSAGE.INVALID_ID),
});
export const monitorParams = params.extend({
  mid: z.string().regex(objectIdPattern, MONITOR_MESSAGE.INVALID_ID),
});
export const memberParams = params.extend({
  uid: z.string().regex(objectIdPattern, WORKSPACE_MESSAGE.INVALID_MEMBER_ID).toLowerCase(),
});
export const roleSchema = memberSchema.pick({ role: true });
