export const ROLE = { OWNER: "owner", ADMIN: "admin", VIEWER: "viewer" } as const;
export const ASSIGNABLE_ROLES = [ROLE.ADMIN, ROLE.VIEWER] as const;
export type AssignedRole = (typeof ASSIGNABLE_ROLES)[number];
export const MEMBER_ACTION = { CHANGE_ROLE: "changeRole", REMOVE: "remove" } as const;
export const OWNER_LIMIT = 3;
export const MEMBER_LIMIT = 5;

export const WORKSPACE_PATH = {
  ROOT: "/",
  DETAIL: "/:wid",
  MEMBERS: "/:wid/members",
  MEMBER: "/:wid/members/:uid",
  MONITORS: "/:wid/monitors",
  MONITOR: "/:wid/monitors/:mid",
} as const;

export const WORKSPACE_MESSAGE = {
  INVALID_ID: "Invalid workspace ID",
  INVALID_MEMBER_ID: "Invalid member ID",
  NOT_FOUND: "Workspace not found",
  OWNER_LIMIT: "Workspace ownership limit reached",
  RENAME_DENIED: "Only workspace owners and admins can rename it",
  DELETED_ACCOUNT: "Deleted account",
  ADD_DENIED: "Only the workspace owner can add members",
  ACCOUNT_NOT_FOUND: "No PulseStack account found for that email address.",
  ALREADY_MEMBER: "This user is already a member.",
  MEMBER_LIMIT: "Workspace member limit reached.",
  MANAGE_DENIED: "Only the workspace owner can manage members",
  OWNER_PROTECTED: "The workspace owner cannot be changed or removed.",
  MEMBER_NOT_FOUND: "Member not found",
} as const;

export const WORKSPACE_ERROR = {
  WORKSPACE_LIMIT_REACHED: "WORKSPACE_LIMIT_REACHED",
  MEMBER_LIMIT_REACHED: "MEMBER_LIMIT_REACHED",
  ALREADY_MEMBER: "ALREADY_MEMBER",
  OWNER_PROTECTED: "OWNER_PROTECTED",
} as const;
