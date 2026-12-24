import { MEMBER_ACTION } from "../constants/workspace.js";
import { addMember, listMembers, manageMember } from "../services/member.service.js";
import { asyncHandler } from "../utils/async-handler.js";

export const list = asyncHandler(async (req, res) => {
  const members = await listMembers(req.user!.id, String(req.params.wid));
  res.json({ success: true, data: { members } });
});

export const add = asyncHandler(async (req, res) => {
  const member = await addMember(req.user!.id, String(req.params.wid), req.body.email, req.body.role);
  res.status(201).json({ success: true, data: { member } });
});

export const changeRole = asyncHandler(async (req, res) => {
  const target = String(req.params.uid);
  const { role } = req.body;
  await manageMember(req.user!.id, String(req.params.wid), target, {
    action: MEMBER_ACTION.CHANGE_ROLE,
    role,
  });
  res.json({ success: true, data: { member: { id: target, role } } });
});

export const remove = asyncHandler(async (req, res) => {
  await manageMember(req.user!.id, String(req.params.wid), String(req.params.uid), {
    action: MEMBER_ACTION.REMOVE,
  });
  res.status(204).end();
});
