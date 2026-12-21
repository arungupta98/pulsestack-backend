import { addMember, listMembers, manageMember } from "../services/member.service.js";
import { emailSchema } from "../validators/auth.validator.js";
import { createMonitor, listMonitors } from "../services/monitor.service.js";
import { monitorSchema } from "../validators/monitor.validator.js";
import { rateLimit } from "express-rate-limit";
import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { createWorkspace, getWorkspace, listWorkspaces, renameWorkspace } from "../services/workspace.service.js";
import { asyncHandler } from "../utils/async-handler.js";

const memberSchema = z.strictObject({ email: emailSchema, role: z.enum(["admin", "viewer"]) });
const nameSchema = z.strictObject({ name: z.string().trim().min(2).max(100) });
const params = z.strictObject({ wid: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid workspace ID") });
const memberParams = params.extend({
  uid: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid member ID").toLowerCase(),
});
const roleSchema = memberSchema.pick({ role: true });
export const workspaceRouter = Router();

workspaceRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
}, authenticate);

workspaceRouter.post("/", validate({ body: nameSchema }), asyncHandler(async (req, res) => {
  const workspace = await createWorkspace(req.user!.id, req.body.name);
  res.status(201).json({ success: true, data: { workspace } });
}));

workspaceRouter.get("/", asyncHandler(async (req, res) => {
  const workspaces = await listWorkspaces(req.user!.id);
  res.json({ success: true, data: { workspaces } });
}));

workspaceRouter.get("/:wid/monitors", validate({ params }), asyncHandler(async (req, res) => {
  const monitors = await listMonitors(req.user!.id, String(req.params.wid));
  res.json({ success: true, data: { monitors } });
}));

workspaceRouter.post("/:wid/monitors",
  rateLimit({ windowMs: 60_000, limit: 60, keyGenerator: req => req.user!.id,
    message: { success: false, message: "Too many monitor requests. Try again in a minute." } }),
  validate({ params, body: monitorSchema }),
  asyncHandler(async (req, res) => {
    const monitor = await createMonitor(req.user!.id, String(req.params.wid), req.body);
    res.status(201).json({ success: true, data: { monitor } });
  })
);

workspaceRouter.get("/:wid/members", validate({ params }), asyncHandler(async (req, res) => {
  const members = await listMembers(req.user!.id, String(req.params.wid));
  res.json({ success: true, data: { members } });
}));

workspaceRouter.post("/:wid/members", validate({ params, body: memberSchema }), asyncHandler(async (req, res) => {
  const member = await addMember(req.user!.id, String(req.params.wid), req.body.email, req.body.role);
  res.status(201).json({ success: true, data: { member } });
}));

workspaceRouter.patch("/:wid/members/:uid",
  validate({ params: memberParams, body: roleSchema }),
  asyncHandler(async (req, res) => {
    const target = String(req.params.uid);
    const { role } = req.body;
    await manageMember(req.user!.id, String(req.params.wid), target, { action: "changeRole", role });
    res.json({ success: true, data: { member: { id: target, role } } });
  })
);

workspaceRouter.delete("/:wid/members/:uid",
  validate({ params: memberParams }),
  asyncHandler(async (req, res) => {
    await manageMember(req.user!.id, String(req.params.wid), String(req.params.uid), { action: "remove" });
    res.status(204).end();
  })
);

workspaceRouter.get("/:wid", validate({ params }), asyncHandler(async (req, res) => {
  const workspace = await getWorkspace(req.user!.id, String(req.params.wid));
  res.json({ success: true, data: { workspace } });
}));

workspaceRouter.patch("/:wid", validate({ params, body: nameSchema }), asyncHandler(async (req, res) => {
  const workspace = await renameWorkspace(req.user!.id, String(req.params.wid), req.body.name);
  res.json({ success: true, data: { workspace } });
}));
