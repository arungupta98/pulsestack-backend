import { PROJECTION, DB_PATH, RETURN_UPDATED } from "../constants/database.js";
import {
  MONITOR_STATE,
  MONITOR_ACTION,
  type MonitorAction,
  MONITOR_LIMIT,
  MONITOR_LIMIT_CODE,
  MONITOR_MESSAGE,
  STATUS_FIELD,
} from "../constants/monitor.js";
import { ROLE, WORKSPACE_MESSAGE } from "../constants/workspace.js";
import { Types } from "mongoose";
import { Workspace } from "../models/workspace.model.js";
import { AppError } from "../utils/app-error.js";
import { validatePublicUrl } from "../utils/public-url.js";
import type { MonitorInput, MonitorPatch } from "../validators/monitor.validator.js";
import { getWorkspace } from "./workspace.service.js";

const writableBy = (userId: string) => ({
  $elemMatch: { userId, role: { $in: [ROLE.OWNER, ROLE.ADMIN] } },
});

const forbidden = () => new AppError(MONITOR_MESSAGE.CREATE_DENIED, 403);

export async function createMonitor(actor: string, id: string, input: MonitorInput) {
  if ((await getWorkspace(actor, id)).role === ROLE.VIEWER) throw forbidden();
  const url = await validatePublicUrl(input.url);
  const monitor = {
    _id: new Types.ObjectId(),
    ...input,
    url,
    configVersion: 1,
    currentState: input.enabled ? MONITOR_STATE.UNKNOWN : MONITOR_STATE.PAUSED,
    createdAt: new Date(),
    lastCheckAt: null,
  };

  // A bounded array keeps quota, current membership and insertion in one atomic write.
  const result = await Workspace.updateOne(
    {
      _id: id,
      members: writableBy(actor),
      [DB_PATH.monitorSlot(MONITOR_LIMIT - 1)]: { $exists: false },
    },
    { $push: { monitors: { $each: [monitor], $position: 0 } } },
    { runValidators: true }
  );
  if (!result.matchedCount) {
    if ((await getWorkspace(actor, id)).role === ROLE.VIEWER) throw forbidden();
    throw new AppError(MONITOR_MESSAGE.LIMIT, 409, undefined, MONITOR_LIMIT_CODE);
  }
  const { _id, ...data } = monitor;
  return { id: _id.toString(), ...data };
}

export async function listMonitors(actor: string, id: string) {
  const workspace = await Workspace.findOne({ _id: id, [DB_PATH.MEMBER_ID]: actor })
    .select(PROJECTION.MONITORS)
    .lean();
  if (!workspace) throw new AppError(WORKSPACE_MESSAGE.NOT_FOUND, 404);
  return (workspace.monitors ?? []).map(({ _id, ...data }) => ({ id: _id.toString(), ...data }));
}

export async function getMonitor(actor: string, workspaceId: string, monitorId: string) {
  const workspace = await Workspace.findOne(
    { _id: workspaceId, [DB_PATH.MEMBER_ID]: actor },
    { _id: 0, monitors: { $elemMatch: { _id: new Types.ObjectId(monitorId) } } }
  ).lean();
  const monitor = workspace?.monitors?.[0];
  if (!monitor) throw new AppError(MONITOR_MESSAGE.NOT_FOUND, 404);
  const { _id, ...data } = monitor;
  return { id: _id.toString(), ...data };
}

export async function updateMonitor(
  actor: string,
  workspaceId: string,
  monitorId: string,
  patch: MonitorPatch
) {
  if ((await getWorkspace(actor, workspaceId)).role === ROLE.VIEWER) {
    throw new AppError(MONITOR_MESSAGE.UPDATE_DENIED, 403);
  }
  const current = await getMonitor(actor, workspaceId, monitorId);
  const changes = { ...patch };
  if (changes.url !== undefined && changes.url !== current.url) {
    changes.url = await validatePublicUrl(changes.url);
  }
  const min = changes.expectedStatusMin ?? current.expectedStatusMin;
  const max = changes.expectedStatusMax ?? current.expectedStatusMax;
  if (min > max) {
    const message = MONITOR_MESSAGE.INVALID_RANGE;
    throw new AppError(message, 400, [
      {
        field: changes.expectedStatusMax === undefined ? STATUS_FIELD.MIN : STATUS_FIELD.MAX,
        message,
      },
    ]);
  }

  const updates: Record<string, string | number> = {};
  for (const key of Object.keys(changes) as (keyof MonitorPatch)[]) {
    const value = changes[key];
    if (value !== undefined && value !== current[key]) updates[DB_PATH.monitorSetting(key)] = value;
  }
  if (!Object.keys(updates).length) return current;

  // Keep the validated status range valid even when two requests edit opposite bounds.
  const mid = new Types.ObjectId(monitorId);
  const workspace = await Workspace.findOneAndUpdate(
    {
      _id: workspaceId,
      members: writableBy(actor),
      monitors: { $elemMatch: { _id: mid, configVersion: current.configVersion } },
    },
    {
      $set: updates,
      $inc: { [DB_PATH.MONITOR_VERSION]: 1 },
    },
    {
      arrayFilters: [{ [DB_PATH.TARGET_ID]: mid }],
      returnDocument: RETURN_UPDATED,
      runValidators: true,
      projection: { _id: 0, monitors: { $elemMatch: { _id: mid } } },
    }
  ).lean();
  const monitor = workspace?.monitors?.[0];
  if (!monitor) throw new AppError(MONITOR_MESSAGE.CONFLICT, 409);
  const { _id, ...data } = monitor;
  return { id: _id.toString(), ...data };
}

export async function deleteMonitor(actor: string, workspaceId: string, monitorId: string) {
  const result = await Workspace.updateOne(
    {
      _id: workspaceId,
      members: writableBy(actor),
      [DB_PATH.MONITOR_ID]: monitorId,
    },
    { $pull: { monitors: { _id: monitorId } } }
  );
  if (result.matchedCount) return;

  if ((await getWorkspace(actor, workspaceId)).role === ROLE.VIEWER) {
    throw new AppError(MONITOR_MESSAGE.DELETE_DENIED, 403);
  }
  throw new AppError(MONITOR_MESSAGE.NOT_FOUND, 404);
}

export async function changeMonitorState(
  actor: string,
  workspaceId: string,
  monitorId: string,
  action: MonitorAction
) {
  const enabled = action === MONITOR_ACTION.RESUME;
  const mid = new Types.ObjectId(monitorId);
  const workspace = await Workspace.findOneAndUpdate(
    {
      _id: workspaceId,
      members: writableBy(actor),
      [DB_PATH.MONITOR_ID]: mid,
    },
    {
      $set: {
        [DB_PATH.MONITOR_ENABLED]: enabled,
        [DB_PATH.MONITOR_STATE]: enabled ? MONITOR_STATE.UNKNOWN : MONITOR_STATE.PAUSED,
      },
      $inc: { [DB_PATH.MONITOR_VERSION]: 1 },
    },
    {
      // Only change state and version when the enabled flag actually changes.
      arrayFilters: [{ [DB_PATH.TARGET_ID]: mid, [DB_PATH.TARGET_ENABLED]: !enabled }],
      returnDocument: RETURN_UPDATED,
      runValidators: true,
      projection: { _id: 0, monitors: { $elemMatch: { _id: mid } } },
    }
  ).lean();
  const monitor = workspace?.monitors?.[0];
  if (!monitor) {
    if ((await getWorkspace(actor, workspaceId)).role === ROLE.VIEWER) {
      throw new AppError(MONITOR_MESSAGE.stateDenied(action), 403);
    }
    throw new AppError(MONITOR_MESSAGE.NOT_FOUND, 404);
  }
  const { _id, ...data } = monitor;
  return { id: _id.toString(), ...data };
}
