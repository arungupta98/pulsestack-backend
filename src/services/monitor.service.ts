import { Types } from "mongoose";
import { Workspace } from "../models/workspace.model.js";
import { AppError } from "../utils/app-error.js";
import { validatePublicUrl } from "../utils/public-url.js";
import type { MonitorInput } from "../validators/monitor.validator.js";
import { getWorkspace } from "./workspace.service.js";

const limit = 10;
const forbidden = () => new AppError("Only owners and admins can create monitors", 403);

export async function createMonitor(actor: string, id: string, input: MonitorInput) {
  if ((await getWorkspace(actor, id)).role === "viewer") throw forbidden();
  const url = await validatePublicUrl(input.url);
  const monitor = {
    _id: new Types.ObjectId(), ...input, url, configVersion: 1,
    currentState: input.enabled ? "UNKNOWN" : "PAUSED",
    createdAt: new Date(), lastCheckAt: null,
  };

  // A bounded array keeps quota, current membership and insertion in one atomic write.
  const result = await Workspace.updateOne({
    _id: id,
    members: { $elemMatch: { userId: actor, role: { $in: ["owner", "admin"] } } },
    [`monitors.${limit - 1}`]: { $exists: false },
  }, { $push: { monitors: { $each: [monitor], $position: 0 } } }, { runValidators: true });
  if (!result.matchedCount) {
    if ((await getWorkspace(actor, id)).role === "viewer") throw forbidden();
    throw new AppError("This workspace already has 10 monitors.", 409, undefined, "MONITOR_LIMIT_REACHED");
  }
  const { _id, ...data } = monitor;
  return { id: _id.toString(), ...data };
}

export async function listMonitors(actor: string, id: string) {
  const workspace = await Workspace.findOne({ _id: id, "members.userId": actor })
    .select("+monitors").lean();
  if (!workspace) throw new AppError("Workspace not found", 404);
  return (workspace.monitors ?? []).map(({ _id, ...data }) => ({ id: _id.toString(), ...data }));
}
