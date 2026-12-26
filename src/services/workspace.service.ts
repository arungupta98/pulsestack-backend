import { DB_PATH, RETURN_UPDATED } from "../constants/database.js";
import { ROLE, OWNER_LIMIT, WORKSPACE_MESSAGE, WORKSPACE_ERROR } from "../constants/workspace.js";
import { isMongoDuplicateKeyError } from "../utils/mongo-error.js";
import { Workspace, type WorkspaceDocument } from "../models/workspace.model.js";
import { AppError } from "../utils/app-error.js";

function present(workspace: WorkspaceDocument, userId: string) {
  const member = workspace.members.find((m) => m.userId.equals(userId));
  if (!member) throw new AppError(WORKSPACE_MESSAGE.NOT_FOUND, 404);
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
        name,
        ownerId: userId,
        ownerSlot,
        members: [{ userId, role: ROLE.OWNER }],
      });
      return present(workspace, userId);
    } catch (error) {
      if (!isMongoDuplicateKeyError(error)) throw error;
    }
  }
  throw new AppError(WORKSPACE_MESSAGE.OWNER_LIMIT, 409, undefined, WORKSPACE_ERROR.WORKSPACE_LIMIT_REACHED);
}

export async function listWorkspaces(userId: string) {
  const workspaces = await Workspace.find({ [DB_PATH.MEMBER_ID]: userId }).sort({ createdAt: -1, _id: -1 });
  return workspaces.map((workspace) => present(workspace, userId));
}

export async function getWorkspace(userId: string, id: string) {
  const workspace = await Workspace.findOne({ _id: id, [DB_PATH.MEMBER_ID]: userId });
  if (!workspace) throw new AppError(WORKSPACE_MESSAGE.NOT_FOUND, 404);
  return present(workspace, userId);
}

export async function renameWorkspace(userId: string, id: string, name: string) {
  // Check membership and role in the write itself so a role change cannot race the rename.
  const workspace = await Workspace.findOneAndUpdate(
    { _id: id, members: { $elemMatch: { userId, role: { $in: [ROLE.OWNER, ROLE.ADMIN] } } } },
    { $set: { name } },
    { returnDocument: RETURN_UPDATED, runValidators: true }
  );
  if (workspace) return present(workspace, userId);

  if (await Workspace.exists({ _id: id, [DB_PATH.MEMBER_ID]: userId })) {
    throw new AppError(WORKSPACE_MESSAGE.RENAME_DENIED, 403);
  }
  throw new AppError(WORKSPACE_MESSAGE.NOT_FOUND, 404);
}
