import { type MonitorAction } from "../constants/monitor.js";
import {
  createMonitor,
  deleteMonitor,
  getMonitor,
  listMonitors,
  changeMonitorState,
  updateMonitor,
} from "../services/monitor.service.js";
import { asyncHandler } from "../utils/async-handler.js";

export const list = asyncHandler(async (req, res) => {
  const monitors = await listMonitors(req.user!.id, String(req.params.wid));
  res.json({ success: true, data: { monitors } });
});

export const get = asyncHandler(async (req, res) => {
  const monitor = await getMonitor(req.user!.id, String(req.params.wid), String(req.params.mid));
  res.json({ success: true, data: { monitor } });
});

export const changeState = (action: MonitorAction) =>
  asyncHandler(async (req, res) => {
    const monitor = await changeMonitorState(
      req.user!.id,
      String(req.params.wid),
      String(req.params.mid),
      action
    );
    res.json({ success: true, data: { monitor } });
  });

export const update = asyncHandler(async (req, res) => {
  const monitor = await updateMonitor(req.user!.id, String(req.params.wid), String(req.params.mid), req.body);
  res.json({ success: true, data: { monitor } });
});

export const remove = asyncHandler(async (req, res) => {
  await deleteMonitor(req.user!.id, String(req.params.wid), String(req.params.mid));
  res.status(204).end();
});

export const create = asyncHandler(async (req, res) => {
  const monitor = await createMonitor(req.user!.id, String(req.params.wid), req.body);
  res.status(201).json({ success: true, data: { monitor } });
});
