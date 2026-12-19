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

export async function getWorkspace(userId: string, id: string) {
  const workspace = await Workspace.findOne({ _id: id, "members.userId": userId });
  if (!workspace) throw new AppError("Workspace not found", 404);
  return present(workspace, userId);
}

export async function renameWorkspace(userId: string, id: string, name: string) {
  // Check ownership in the write itself so a role change cannot race the rename.
  const workspace = await Workspace.findOneAndUpdate(
    { _id: id, ownerId: userId, members: { $elemMatch: { userId, role: "owner" } } },
    { $set: { name } },
    { returnDocument: "after", runValidators: true }
  );
  if (workspace) return present(workspace, userId);

  if (await Workspace.exists({ _id: id, "members.userId": userId })) {
    throw new AppError("Only the workspace owner can rename it", 403);
  }
  throw new AppError("Workspace not found", 404);
}
