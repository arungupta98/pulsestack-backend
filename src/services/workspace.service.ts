import { isMongoDuplicateKeyError } from "../middlewares/error.middleware.js";
import { OWNER_LIMIT, Workspace, type WorkspaceDocument } from "../models/workspace.model.js";
import { AppError } from "../utils/app-error.js";

function present(workspace: WorkspaceDocument, userId: string) {
  const member = workspace.members.find(m => m.userId.equals(userId));
  if (!member) throw new AppError("Workspace not found", 404);
  return {
    id: workspace._id.toString(),
    name: workspace.name,
    role: member.role,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  };
}

export async function createWorkspace(userId: string, name: string) {
  // The unique index arbitrates concurrent claims, even across API processes.
  await Workspace.init();
  for (let ownerSlot = 1; ownerSlot <= OWNER_LIMIT; ownerSlot++) {
    try {
      const workspace = await Workspace.create({
        name, ownerId: userId, ownerSlot,
        members: [{ userId, role: "owner" }],
      });
      return present(workspace, userId);
    } catch (error) {
      if (!isMongoDuplicateKeyError(error)) throw error;
    }
  }
  throw new AppError("Workspace ownership limit reached", 409, undefined, "WORKSPACE_LIMIT_REACHED");
}

export async function listWorkspaces(userId: string) {
  const workspaces = await Workspace.find({ "members.userId": userId })
    .sort({ createdAt: -1, _id: -1 });
  return workspaces.map(workspace => present(workspace, userId));
}
