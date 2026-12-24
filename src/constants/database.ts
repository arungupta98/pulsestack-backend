export const MODEL = { USER: "User", WORKSPACE: "Workspace", SESSION: "Session" } as const;
export const PROJECTION = {
  PASSWORD: "+passwordHash",
  MEMBER: "name email",
  MONITORS: "+monitors",
} as const;

export const DB_PATH = {
  MEMBER_ID: "members.userId",
  MEMBER_ROLE: "members.$[target].role",
  TARGET_USER: "target.userId",
  MONITOR_ID: "monitors._id",
  TARGET_ID: "target._id",
  TARGET_ENABLED: "target.enabled",
  MONITOR_VERSION: "monitors.$[target].configVersion",
  MONITOR_ENABLED: "monitors.$[target].enabled",
  MONITOR_STATE: "monitors.$[target].currentState",
  monitorSetting: (key: string) => `monitors.$[target].${key}`,
  memberSlot: (index: number) => `members.${index}`,
  monitorSlot: (index: number) => `monitors.${index}`,
} as const;
export const RETURN_UPDATED = "after";
