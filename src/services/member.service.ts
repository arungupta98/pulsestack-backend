import { PROJECTION, DB_PATH } from "../constants/database.js";
import {
  ROLE,
  ASSIGNABLE_ROLES,
  type AssignedRole,
  MEMBER_ACTION,
  MEMBER_LIMIT,
  WORKSPACE_MESSAGE,
  WORKSPACE_ERROR,
} from "../constants/workspace.js";
import { Workspace } from "../models/workspace.model.js";
import { User } from "../models/user.model.js";
import { AppError } from "../utils/app-error.js";
import { getWorkspace } from "./workspace.service.js";

export async function listMembers(userId: string, id: string) {
  const workspace = await Workspace.findOne({ _id: id, [DB_PATH.MEMBER_ID]: userId });
  if (!workspace) throw new AppError(WORKSPACE_MESSAGE.NOT_FOUND, 404);

  const users = await User.find({ _id: { $in: workspace.members.map((m) => m.userId) } })
    .select(PROJECTION.MEMBER)
    .lean();
  return workspace.members.map(({ userId, role }) => {
    const user = users.find((candidate) => candidate._id.equals(userId));
    return {
      id: userId.toString(),
      name: user?.name ?? WORKSPACE_MESSAGE.DELETED_ACCOUNT,
      email: user?.email ?? null,
      role,
    };
  });
}

export async function addMember(userId: string, id: string, email: string, role: AssignedRole) {
  const denied = () => new AppError(WORKSPACE_MESSAGE.ADD_DENIED, 403);
  // Authorize before looking up an email, then enforce the same rule in the write.
  if ((await getWorkspace(userId, id)).role !== ROLE.OWNER) throw denied();
  const user = await User.findOne({ email }).select(PROJECTION.MEMBER);
  if (!user) throw new AppError(WORKSPACE_MESSAGE.ACCOUNT_NOT_FOUND, 404);

  const result = await Workspace.updateOne(
    {
      _id: id,
      ownerId: userId,
      members: { $elemMatch: { userId, role: ROLE.OWNER } },
      [DB_PATH.MEMBER_ID]: { $ne: user._id },
      [DB_PATH.memberSlot(MEMBER_LIMIT - 1)]: { $exists: false },
    },
    { $push: { members: { userId: user._id, role } } },
    { runValidators: true }
  );

  if (result.modifiedCount === 1) {
    return { id: user._id.toString(), name: user.name, email: user.email, role };
  }
  const current = await Workspace.findOne({ _id: id, [DB_PATH.MEMBER_ID]: userId });
  if (!current) throw new AppError(WORKSPACE_MESSAGE.NOT_FOUND, 404);
  if (
    !current.ownerId.equals(userId) ||
    !current.members.some((m) => m.userId.equals(userId) && m.role === ROLE.OWNER)
  )
    throw denied();
  if (current.members.some((m) => m.userId.equals(user._id))) {
    throw new AppError(WORKSPACE_MESSAGE.ALREADY_MEMBER, 409, undefined, WORKSPACE_ERROR.ALREADY_MEMBER);
  }
  throw new AppError(WORKSPACE_MESSAGE.MEMBER_LIMIT, 409, undefined, WORKSPACE_ERROR.MEMBER_LIMIT_REACHED);
}

type MemberChange =
  | { action: typeof MEMBER_ACTION.CHANGE_ROLE; role: AssignedRole }
  | { action: typeof MEMBER_ACTION.REMOVE };

export async function manageMember(actor: string, id: string, target: string, change: MemberChange) {
  // Both memberships must match in the same document at the time of the write.
  const filter = {
    _id: id,
    ownerId: actor,
    $and: [
      { members: { $elemMatch: { userId: actor, role: ROLE.OWNER } } },
      { members: { $elemMatch: { userId: target, role: { $in: ASSIGNABLE_ROLES } } } },
    ],
  };
  if (actor !== target) {
    const result =
      change.action === MEMBER_ACTION.REMOVE
        ? await Workspace.updateOne(filter, { $pull: { members: { userId: target } } })
        : await Workspace.updateOne(
            filter,
            { $set: { [DB_PATH.MEMBER_ROLE]: change.role } },
            {
              arrayFilters: [{ [DB_PATH.TARGET_USER]: target }],
              runValidators: true,
            }
          );

    // Setting an already assigned role is a successful idempotent request.
    if (result.matchedCount === 1) return;
  }

  const workspace = await getWorkspace(actor, id);
  if (workspace.role !== ROLE.OWNER) {
    throw new AppError(WORKSPACE_MESSAGE.MANAGE_DENIED, 403);
  }
  if (actor === target) {
    throw new AppError(WORKSPACE_MESSAGE.OWNER_PROTECTED, 409, undefined, WORKSPACE_ERROR.OWNER_PROTECTED);
  }
  throw new AppError(WORKSPACE_MESSAGE.MEMBER_NOT_FOUND, 404);
}
