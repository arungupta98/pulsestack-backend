import {
  createWorkspace,
  getWorkspace,
  listWorkspaces,
  renameWorkspace,
} from "../services/workspace.service.js";
import { asyncHandler } from "../utils/async-handler.js";

export const create = asyncHandler(async (req, res) => {
  const workspace = await createWorkspace(req.user!.id, req.body.name);
  res.status(201).json({ success: true, data: { workspace } });
});

export const list = asyncHandler(async (req, res) => {
  const workspaces = await listWorkspaces(req.user!.id);
  res.json({ success: true, data: { workspaces } });
});

export const get = asyncHandler(async (req, res) => {
  const workspace = await getWorkspace(req.user!.id, String(req.params.wid));
  res.json({ success: true, data: { workspace } });
});

export const rename = asyncHandler(async (req, res) => {
  const workspace = await renameWorkspace(req.user!.id, String(req.params.wid), req.body.name);
  res.json({ success: true, data: { workspace } });
});
