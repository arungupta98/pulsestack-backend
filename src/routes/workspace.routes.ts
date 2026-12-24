import { MONITOR_ACTION, MONITOR_RATE, MONITOR_MESSAGE } from "../constants/monitor.js";
import { WORKSPACE_PATH } from "../constants/workspace.js";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { HTTP_HEADERS } from "../constants/index.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { monitorPatchSchema, monitorSchema } from "../validators/monitor.validator.js";
import {
  emptyBody,
  memberParams,
  memberSchema,
  monitorParams,
  nameSchema,
  params,
  roleSchema,
} from "../validators/workspace.validator.js";
import * as workspace from "../controllers/workspace.controller.js";
import * as monitor from "../controllers/monitor.controller.js";
import * as member from "../controllers/member.controller.js";

export const workspaceRouter = Router();

workspaceRouter.use((_req, res, next) => {
  res.set(HTTP_HEADERS.CACHE_CONTROL, HTTP_HEADERS.NO_STORE);
  next();
}, authenticate);

workspaceRouter.post(WORKSPACE_PATH.ROOT, validate({ body: nameSchema }), workspace.create);

workspaceRouter.get(WORKSPACE_PATH.ROOT, workspace.list);

workspaceRouter.get(WORKSPACE_PATH.MONITORS, validate({ params }), monitor.list);

workspaceRouter.get(WORKSPACE_PATH.MONITOR, validate({ params: monitorParams }), monitor.get);

const monitorWriteLimit = rateLimit({
  windowMs: MONITOR_RATE.WINDOW_MS,
  limit: MONITOR_RATE.MAX,
  keyGenerator: (req) => req.user!.id,
  message: { success: false, message: MONITOR_MESSAGE.RATE_LIMIT },
});

for (const action of Object.values(MONITOR_ACTION)) {
  workspaceRouter.post(
    `${WORKSPACE_PATH.MONITOR}/${action}`,
    monitorWriteLimit,
    validate({ params: monitorParams, body: emptyBody }),
    monitor.changeState(action)
  );
}

workspaceRouter.patch(
  WORKSPACE_PATH.MONITOR,
  monitorWriteLimit,
  validate({ params: monitorParams, body: monitorPatchSchema }),
  monitor.update
);

workspaceRouter.delete(
  WORKSPACE_PATH.MONITOR,
  monitorWriteLimit,
  validate({ params: monitorParams }),
  monitor.remove
);

workspaceRouter.post(
  WORKSPACE_PATH.MONITORS,
  monitorWriteLimit,
  validate({ params, body: monitorSchema }),
  monitor.create
);

workspaceRouter.get(WORKSPACE_PATH.MEMBERS, validate({ params }), member.list);

workspaceRouter.post(WORKSPACE_PATH.MEMBERS, validate({ params, body: memberSchema }), member.add);

workspaceRouter.patch(
  WORKSPACE_PATH.MEMBER,
  validate({ params: memberParams, body: roleSchema }),
  member.changeRole
);

workspaceRouter.delete(WORKSPACE_PATH.MEMBER, validate({ params: memberParams }), member.remove);

workspaceRouter.get(WORKSPACE_PATH.DETAIL, validate({ params }), workspace.get);

workspaceRouter.patch(WORKSPACE_PATH.DETAIL, validate({ params, body: nameSchema }), workspace.rename);
