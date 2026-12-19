import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { createWorkspace, listWorkspaces } from "../services/workspace.service.js";
import { asyncHandler } from "../utils/async-handler.js";

const createSchema = z.strictObject({ name: z.string().trim().min(2).max(100) });
export const workspaceRouter = Router();

workspaceRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
}, authenticate);

workspaceRouter.post("/", validate({ body: createSchema }), asyncHandler(async (req, res) => {
  const workspace = await createWorkspace(req.user!.id, req.body.name);
  res.status(201).json({ success: true, data: { workspace } });
}));

workspaceRouter.get("/", asyncHandler(async (req, res) => {
  const workspaces = await listWorkspaces(req.user!.id);
  res.json({ success: true, data: { workspaces } });
}));
