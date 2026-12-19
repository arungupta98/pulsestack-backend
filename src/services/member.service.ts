import { Workspace } from "../models/workspace.model.js";
import { User } from "../models/user.model.js";
import { AppError } from "../utils/app-error.js";
import { getWorkspace } from "./workspace.service.js";

const MEMBER_LIMIT = 5;
type AssignedRole = "admin" | "viewer";

export async function listMembers(userId: string, id: string) {
  const workspace = await Workspace.findOne({ _id: id, "members.userId": userId });
  if (!workspace) throw new AppError("Workspace not found", 404);

  const users = await User.find({ _id: { $in: workspace.members.map(m => m.userId) } })
    .select("name email").lean();
  return workspace.members.map(({ userId, role }) => {
    const user = users.find(candidate => candidate._id.equals(userId));
    return {
      id: userId.toString(),
      name: user?.name ?? "Deleted account",
      email: user?.email ?? null,
      role,
    };
  });
}

export async function addMember(userId: string, id: string, email: string, role: AssignedRole) {
  const denied = () => new AppError("Only the workspace owner can add members", 403);
  // Authorize before looking up an email, then enforce the same rule in the write.
  if ((await getWorkspace(userId, id)).role !== "owner") throw denied();
  const user = await User.findOne({ email }).select("name email");
  if (!user) throw new AppError("No PulseStack account found for that email address.", 404);

  const result = await Workspace.updateOne({
    _id: id,
    ownerId: userId,
    members: { $elemMatch: { userId, role: "owner" } },
    "members.userId": { $ne: user._id },
    [`members.${MEMBER_LIMIT - 1}`]: { $exists: false },
  }, { $push: { members: { userId: user._id, role } } }, { runValidators: true });

  if (result.modifiedCount === 1) {
    return { id: user._id.toString(), name: user.name, email: user.email, role };
  }
  const current = await Workspace.findOne({ _id: id, "members.userId": userId });
  if (!current) throw new AppError("Workspace not found", 404);
  if (!current.ownerId.equals(userId) ||
      !current.members.some(m => m.userId.equals(userId) && m.role === "owner")) throw denied();
  if (current.members.some(m => m.userId.equals(user._id))) {
    throw new AppError("This user is already a member.", 409, undefined, "ALREADY_MEMBER");
  }
  throw new AppError("Workspace member limit reached.", 409, undefined, "MEMBER_LIMIT_REACHED");
}
