import dns from "node:dns/promises";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { Workspace } from "../src/models/workspace.model.js";
import { User } from "../src/models/user.model.js";
import { signAccessToken } from "../src/utils/jwt.js";

test("workspace API", async t => {
  process.env.JWT_SECRET = "workspace-test-only";
  await connectDatabase(process.env.TEST_MONGODB_URI ||
    "mongodb://127.0.0.1:27017/pulsestack_test_workspaces");
  const server = createApp().listen(0, "127.0.0.1");
  t.after(async () => {
    server.close();
    await Workspace.deleteMany({});
    await User.deleteMany({});
    await disconnectDatabase();
  });
  await once(server, "listening");
  const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/v1/workspaces";
  const request = (token?: string, body?: object) => fetch(url, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
    body: JSON.stringify(body),
  });
  const [alice, bob, carol, dan, eve, fred, grace] = await User.create(["Alice", "Bob", "Carol", "Dan", "Eve", "Fred", "Grace"].map(name => ({
    name, email: name.toLowerCase() + "@example.org", passwordHash: "unused-test-password-hash",
  })));
  const a = signAccessToken(alice.id, alice.email);
  const b = signAccessToken(bob.id, bob.email);

  await t.test("protects both routes and rejects invalid names and ownership injection", async () => {
    assert.equal((await request()).status, 401);
    assert.equal((await request(undefined, { name: "Team" })).status, 401);
    for (const body of [{}, { name: "  " }, { name: "x" }, { name: "x".repeat(101) },
    { name: "Team", ownerId: bob.id }, { name: "Team", role: "admin" }]) {
      assert.equal((await request(a, body)).status, 400);
    }
    assert.equal(await Workspace.countDocuments(), 0);
  });

  await t.test("creates an owner and limits visibility to members", async () => {
    const response = await request(a, { name: "  Example team  " });
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const { data: { workspace } } = await response.json();
    assert.equal(workspace.name, "Example team");
    assert.equal(workspace.role, "owner");
    assert.deepEqual(Object.keys(workspace).sort(), ["createdAt", "id", "name", "role", "updatedAt"]);
    assert.deepEqual((await (await request(a)).json()).data.workspaces, [workspace]);
    assert.deepEqual((await (await request(b)).json()).data.workspaces, []);
    await Workspace.updateOne({ _id: workspace.id },
      { $push: { members: { userId: bob._id, role: "viewer" } } });
    assert.equal((await (await request(b)).json()).data.workspaces[0].role, "viewer");
  });

  const detail = (id: string, token?: string, body?: object) => fetch(url + "/" + id, {
    method: body ? "PATCH" : "GET",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
    body: JSON.stringify(body),
  });
  const id = (await Workspace.findOne({ ownerId: alice._id }).orFail()).id;

  await t.test("requires authentication and valid IDs for both operations", async () => {
    for (const body of [undefined, { name: "Updated" }]) {
      assert.equal((await detail(id, undefined, body)).status, 401);
      assert.equal((await detail("bad-id", a, body)).status, 400);
    }
  });

  await t.test("rejects invalid names, owner overrides and member changes", async () => {
    for (const body of [{}, { name: " " }, { name: "x".repeat(101) },
    { name: "New", ownerId: bob.id }, { name: "New", members: [] }]) {
      assert.equal((await detail(id, a, body)).status, 400);
    }
  });

  await t.test("allows owners and admins to rename and viewers to read only", async () => {
    for (const role of ["viewer", "admin"]) {
      await Workspace.updateOne({ _id: id, "members.userId": bob._id },
        { $set: { "members.$.role": role } });
      const read = await detail(id, b);
      assert.equal(read.status, 200);
      assert.equal(read.headers.get("cache-control"), "no-store");
      assert.equal((await read.json()).data.workspace.role, role);
      if (role === "viewer") {
        assert.equal((await detail(id, b, { name: "Forbidden" })).status, 403);
        assert.equal((await detail(id, a).then(r => r.json())).data.workspace.name, "Example team");
      }
    }
    const adminUpdate = await detail(id, b, { name: "Admin update" });
    assert.equal(adminUpdate.status, 200);
    assert.equal((await adminUpdate.json()).data.workspace.role, "admin");
    assert.equal((await detail(id, a).then(r => r.json())).data.workspace.name, "Admin update");
    const updated = await detail(id, a, { name: "  Client sites  " });
    assert.equal(updated.status, 200);
    assert.equal(updated.headers.get("cache-control"), "no-store");
    const workspace = (await updated.json()).data.workspace;
    assert.equal(workspace.id, id);
    assert.equal(workspace.name, "Client sites");
    assert.equal(workspace.role, "owner");
    assert.deepEqual((await (await request(a)).json()).data.workspaces, [workspace]);
    assert.equal((await (await detail(id, b)).json()).data.workspace.name, "Client sites");
  });

  await t.test("enforces the three-owner-slot limit under concurrent writes", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) =>
      request(b, { name: "Team " + i })));
    assert.deepEqual(results.map(r => r.status).sort(), [201, 201, 201, 409, 409, 409]);
    assert.equal((await (await request(b)).json()).data.workspaces.length, 4);
    assert.equal((await (await request(a)).json()).data.workspaces.length, 1);
  });

  await t.test("hides unrelated workspaces behind the same 404 as missing records", async () => {
    const other = await Workspace.findOne({ ownerId: bob._id }).orFail();
    for (const body of [undefined, { name: "Unauthorized" }]) {
      const foreign = await detail(other.id, a, body);
      const missing = await detail("000000000000000000000000", a, body);
      assert.equal(foreign.status, 404);
      assert.equal(missing.status, 404);
      assert.deepEqual(await foreign.json(), await missing.json());
    }
    assert.equal((await Workspace.findById(other.id).orFail()).name, other.name);
  });

  const c = signAccessToken(carol.id, carol.email);
  const invite = { email: "  CAROL@example.org ", role: "viewer" };
  const members = (token?: string, body?: object, wid = id) => fetch(url + "/" + wid + "/members", {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
    body: JSON.stringify(body),
  });

  await t.test("members require authentication, valid IDs and strict input", async () => {
    assert.equal((await members()).status, 401);
    assert.equal((await members(undefined, invite)).status, 401);
    assert.equal((await members(a, undefined, "bad")).status, 400);
    for (const body of [{}, { ...invite, role: "owner" }, { ...invite, email: "invalid" },
    { ...invite, userId: bob.id }, { ...invite, role: { $ne: "owner" } }]) {
      assert.equal((await members(a, body)).status, 400);
    }
    assert.equal((await members(a, { ...invite, email: "missing@example.org" })).status, 404);
    assert.equal((await members(a, { ...invite, email: alice.email })).status, 409);
  });

  await t.test("only owners add users and members see safe profile fields", async () => {
    assert.equal((await members(c)).status, 404);
    assert.equal((await members(c, invite)).status, 404);
    assert.equal((await members(b, invite)).status, 403);
    const added = await members(a, invite);
    assert.equal(added.status, 201);
    const member = { id: carol.id, name: carol.name, email: carol.email, role: "viewer" };
    assert.deepEqual((await added.json()).data.member, member);
    const result = await members(c);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "no-store");
    assert.deepEqual((await result.json()).data.members.at(-1), member);
    assert.equal((await members(c, invite)).status, 403);
    assert.equal((await members(a, invite)).status, 409);
    assert.equal((await (await detail(id, c)).json()).data.workspace.role, "viewer");
  });

  await t.test("simultaneous adds claim a single membership and respect the final seat", async () => {
    const add = (email: string) => members(a, { email, role: "admin" });
    const duplicate = await Promise.all([add(dan.email), add(dan.email)]);
    assert.deepEqual(duplicate.map(r => r.status).sort(), [201, 409]);
    const last = await Promise.all([add(eve.email), add(fred.email)]);
    assert.deepEqual(last.map(r => r.status).sort(), [201, 409]);
    assert.equal((await last.find(r => r.status === 409)!.json()).code, "MEMBER_LIMIT_REACHED");
    const roster = (await (await members(a)).json()).data.members;
    assert.equal(roster.length, 5);
    assert.equal(new Set(roster.map((m: { id: string }) => m.id)).size, 5);
  });

  const change = (token: string | undefined, uid: string, body?: object, wid = id) =>
    fetch(url + "/" + wid + "/members/" + uid, {
      method: body ? "PATCH" : "DELETE",
      headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: JSON.stringify(body),
    });
  const promote = { role: "admin" };

  await t.test("validates member IDs and accepts only an admin or viewer role", async () => {
    for (const body of [{}, { role: "owner" }, { ...promote, email: bob.email }, { role: 1 }]) {
      assert.equal((await change(a, carol.id, body)).status, 400);
    }
    for (const body of [undefined, promote]) {
      assert.equal((await change(undefined, carol.id, body)).status, 401);
      assert.equal((await change(a, "bad", body)).status, 400);
      assert.equal((await change(a, carol.id, body, "bad")).status, 400);
    }
  });

  await t.test("protects the owner and blocks unauthorized or foreign workspace changes", async () => {
    const other = await Workspace.findOne({ ownerId: bob._id }).orFail();
    for (const body of [undefined, promote]) {
      assert.equal((await change(b, carol.id, body)).status, 403);
      assert.equal((await change(c, bob.id, body)).status, 403);
      assert.equal((await change(a, bob.id, body, other.id)).status, 404);
      assert.equal((await change(a, "000000000000000000000000", body)).status, 404);
      const self = await change(a, alice.id.toUpperCase(), body);
      assert.equal(self.status, 409);
      assert.equal((await self.json()).code, "OWNER_PROTECTED");
    }
  });

  await t.test("updates the target role and leaves the owner unchanged", async () => {
    for (const role of ["admin", "admin", "viewer"]) {
      const response = await change(a, carol.id, { role });
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).data.member, { id: carol.id, role });
      assert.equal((await (await detail(id, c)).json()).data.workspace.role, role);
    }
    assert.equal((await (await detail(id, a)).json()).data.workspace.role, "owner");
  });

  await t.test("removal revokes access on the next request and frees one seat", async () => {
    const removals = await Promise.all([change(a, carol.id), change(a, carol.id)]);
    assert.deepEqual(removals.map(r => r.status).sort(), [204, 404]);
    assert.equal((await detail(id, c)).status, 404);
    assert.equal((await members(c)).status, 404);
    assert.deepEqual((await (await request(c)).json()).data.workspaces, []);
    assert.equal((await (await members(a)).json()).data.members.length, 4);
    assert.equal((await members(a, invite)).status, 201);
  });

  const monitors = (token?: string, body?: object, wid = id) => fetch(url + "/" + wid + "/monitors", {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
    body: JSON.stringify(body),
  });
  const sample = { name: "  Public API  ", url: "https://1.1.1.1/health" };

  await t.test("monitor requests require membership and creation requires admin or owner", async () => {
    const other = await Workspace.findOne({ ownerId: bob._id }).orFail();
    for (const body of [undefined, sample]) {
      assert.equal((await monitors(undefined, body)).status, 401);
      assert.equal((await monitors(a, body, "bad")).status, 400);
      assert.equal((await monitors(a, body, other.id)).status, 404);
    }
    assert.equal((await monitors(c, sample)).status, 403);
    assert.deepEqual((await (await monitors(c)).json()).data.monitors, []);
  });

  await t.test("rejects disallowed URLs and unsafe settings before insertion", async () => {
    for (const url of ["file:///etc", "http://localhost", "https://service.internal",
      "http://127.1", "http://0x7f000001", "http://2130706433", "http://%31%32%37.0.0.1",
      "http://169.254.169.254", "http://10.0.0.1", "http://192.168.0.1", "https://[::1]",
      "https://[::ffff:127.0.0.1]", "https://[2001:db8::1]", "https://[fc00::1]",
      "http://1.1.1.1:8080", "https://user@1.1.1.1", "https://1.1.1.1/?key=test",
      "http://1.1.1.1/#x", "https://224.0.0.1", "https://100.64.0.1"]) {
      assert.equal((await monitors(a, { ...sample, url })).status, 400, url);
    }
    for (const field of [{ method: "POST" }, { intervalSec: 30 }, { timeoutMs: 10001 },
    { expectedStatusMax: 199 }, { expectedStatusMin: 0 }, { failureThreshold: 0 },
    { recoveryThreshold: 11 }, { headers: {} }, { enabled: "true" }, { workspaceId: id }]) {
      assert.equal((await monitors(a, { ...sample, ...field })).status, 400);
    }
  });

  await t.test("checks both DNS families on every create and fails closed", async t => {
    t.mock.method(dns, "resolve4", async () => ["1.1.1.1"]);
    const ipv6 = t.mock.method(dns, "resolve6", async () => ["2606:4700:4700::1111"]);
    const input = { ...sample, url: "https://api.example.com" };
    const created = await monitors(b, input);
    assert.equal(created.status, 201);
    const { data: { monitor } } = await created.json();
    assert.equal(monitor.name, "Public API");
    assert.equal(monitor.url, "https://api.example.com/");
    assert.equal(monitor.currentState, "UNKNOWN");
    assert.equal(monitor.lastCheckAt, null);
    assert.equal(monitor.intervalSec, 60);
    assert.equal(monitor.timeoutMs, 5000);
    ipv6.mock.mockImplementation(async () => ["::1"]);
    assert.equal((await monitors(b, input)).status, 400);
    ipv6.mock.mockImplementation(async () => { throw new Error("DNS failed"); });
    assert.equal((await monitors(b, input)).status, 400);
    assert.deepEqual((await (await monitors(c)).json()).data.monitors, [monitor]);
  });

  await t.test("saves custom settings and returns newest first", async () => {
    const response = await monitors(a, { ...sample, method: "HEAD", intervalSec: 600, enabled: false });
    assert.equal(response.status, 201);
    const first = (await (await monitors(c)).json()).data.monitors[0];
    assert.equal(first.method, "HEAD");
    assert.equal(first.currentState, "PAUSED");
    assert.equal(first.intervalSec, 600);
    assert.equal(first._id, undefined);
  });

  const monitorDetail = (mid: string, token?: string, wid = id) =>
    fetch(url + "/" + wid + "/monitors/" + mid, {
      headers: token ? { Authorization: "Bearer " + token } : {},
    });

  await t.test("all member roles can fetch exactly the requested monitor", async () => {
    const { data } = await (await monitors(a)).json();
    assert.equal(data.monitors.length, 2);
    for (const expected of data.monitors) {
      for (const token of [a, b, c]) {
        const response = await monitorDetail(expected.id.toUpperCase(), token);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.deepEqual(await response.json(), { success: true, data: { monitor: expected } });
      }
    }
  });

  await t.test("monitor details validate IDs and hide missing or inaccessible monitors", async () => {
    const { data } = await (await monitors(a)).json();
    const mid = data.monitors[0].id;
    assert.equal((await monitorDetail(mid)).status, 401);
    assert.equal((await monitorDetail("bad", a)).status, 400);
    assert.equal((await monitorDetail(mid, a, "bad")).status, 400);
    const other = await Workspace.findOne({ ownerId: bob._id }).orFail();
    const outsider = signAccessToken(grace.id, grace.email);
    const missing = await monitorDetail("000000000000000000000000", a);
    assert.equal(missing.status, 404);
    const error = await missing.json();
    for (const response of [await monitorDetail(mid, b, other.id), await monitorDetail(mid, outsider)]) {
      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), error);
    }
  });

  const patchMonitor = (mid: string, body: object, token?: string, wid = id) =>
    fetch(url + "/" + wid + "/monitors/" + mid, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: JSON.stringify(body),
    });

  await t.test("monitor edits require an owner or admin in the target workspace", async () => {
    const mid = (await (await monitors(a)).json()).data.monitors[0].id;
    const other = await Workspace.findOne({ ownerId: bob._id }).orFail();
    const body = { name: "Restricted" };
    assert.equal((await patchMonitor(mid, body)).status, 401);
    assert.equal((await patchMonitor(mid, body, c)).status, 403);
    assert.equal((await patchMonitor(mid, body, signAccessToken(grace.id, grace.email))).status, 404);
    assert.equal((await patchMonitor(mid, body, b, other.id)).status, 404);
    assert.equal((await patchMonitor(mid, body, a, "bad")).status, 400);
    assert.equal((await patchMonitor("bad", body, a)).status, 400);
    assert.equal((await patchMonitor("000000000000000000000000", body, a)).status, 404);
  });

  await t.test("invalid edits and protected fields leave monitor configuration unchanged", async t => {
    const original = (await (await monitors(a)).json()).data.monitors[0];
    t.mock.method(dns, "resolve4", async () => ["1.1.1.1"]);
    t.mock.method(dns, "resolve6", async () => ["::1"]);
    for (const body of [{}, { name: " " }, { method: "POST" }, { intervalSec: 30 }, { timeoutMs: null },
      { expectedStatusMin: 300 }, { expectedStatusMax: 199 }, { failureThreshold: 0 }, { recoveryThreshold: 11 },
      { enabled: true }, { name: "Changed", currentState: "UNKNOWN" }, { lastCheckAt: null }, { configVersion: 4 },
      { id: original.id }, { url: "http://127.0.0.1" }, { url: "https://unsafe.example.org" }]) {
      assert.equal((await patchMonitor(original.id, body, b)).status, 400, JSON.stringify(body));
    }
    assert.deepEqual((await (await monitorDetail(original.id, a)).json()).data.monitor, original);
  });

  await t.test("partial edits preserve paused state, sibling monitors and version on a no-op", async () => {
    const [original, sibling] = (await (await monitors(a)).json()).data.monitors;
    const rename = await patchMonitor(original.id, { name: "  Renamed  " }, a);
    assert.equal(rename.status, 200);
    const renamed = { ...original, name: "Renamed", configVersion: original.configVersion + 1 };
    assert.deepEqual(await rename.json(), { success: true, data: { monitor: renamed } });
    const changes = { method: "GET", intervalSec: 300, timeoutMs: 2000, expectedStatusMin: 300,
      expectedStatusMax: 399, failureThreshold: 4, recoveryThreshold: 2, url: "https://8.8.8.8" };
    const expected = { ...renamed, ...changes, url: changes.url + "/", configVersion: renamed.configVersion + 1 };
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await patchMonitor(original.id, changes, b);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual((await response.json()).data.monitor, expected);
    }
    assert.deepEqual((await (await monitors(c)).json()).data.monitors, [expected, sibling]);
  });

  await t.test("concurrent edits cannot invert the expected status range", async () => {
    const original = (await (await monitors(a)).json()).data.monitors[1];
    const results = await Promise.all([
      patchMonitor(original.id, { expectedStatusMin: 280 }, b),
      patchMonitor(original.id, { expectedStatusMax: 220 }, b),
    ]);
    assert.equal(results.filter(r => r.ok).length, 1);
    assert.ok(results.some(r => r.status === 409 || r.status === 400));
    const saved = (await (await monitorDetail(original.id, a)).json()).data.monitor;
    assert.ok(saved.expectedStatusMin <= saved.expectedStatusMax);
    assert.equal(saved.configVersion, original.configVersion + 1);
  });

  await t.test("limits concurrent monitor creation to ten per workspace", async () => {
    const results = await Promise.all(Array.from({ length: 11 }, (_, i) =>
      monitors(b, { ...sample, name: "Site " + i })));
    assert.equal(results.filter(r => r.status === 201).length, 8);
    assert.equal(results.filter(r => r.status === 409).length, 3);
    assert.equal((await (await monitors(a)).json()).data.monitors.length, 10);
  });

  const removeMonitor = (mid: string, token?: string, wid = id) =>
    fetch(url + "/" + wid + "/monitors/" + mid, {
      method: "DELETE",
      headers: token ? { Authorization: "Bearer " + token } : {},
    });

  await t.test("monitor deletion validates IDs, membership and workspace scope", async () => {
    const before = (await (await monitors(a)).json()).data.monitors;
    const mid = before[0].id;
    const other = await Workspace.findOne({ ownerId: bob._id }).orFail();
    assert.equal((await removeMonitor(mid)).status, 401);
    assert.equal((await removeMonitor("bad", a)).status, 400);
    assert.equal((await removeMonitor(mid, a, "bad")).status, 400);
    assert.equal((await removeMonitor(mid, c)).status, 403);
    assert.equal((await removeMonitor(mid, signAccessToken(grace.id, grace.email))).status, 404);
    assert.equal((await removeMonitor(mid, b, other.id)).status, 404);
    assert.deepEqual((await (await monitors(a)).json()).data.monitors, before);
  });

  await t.test("owner deletion removes only the target and frees exactly one slot", async () => {
    const before = (await (await monitors(a)).json()).data.monitors;
    const [target] = before.splice(4, 1);
    const response = await removeMonitor(target.id.toUpperCase(), a);
    assert.equal(response.status, 204);
    assert.equal(await response.text(), "");
    assert.equal((await monitorDetail(target.id, a)).status, 404);
    assert.equal((await removeMonitor(target.id, a)).status, 404);
    assert.deepEqual((await (await monitors(c)).json()).data.monitors, before);
    assert.equal((await monitors(a, sample)).status, 201);
    assert.equal((await monitors(a, sample)).status, 409);
  });

  await t.test("only one concurrent admin deletion succeeds", async () => {
    const [target, ...remaining] = (await (await monitors(b)).json()).data.monitors;
    const results = await Promise.all([removeMonitor(target.id, b), removeMonitor(target.id, b)]);
    assert.deepEqual(results.map(r => r.status).sort(), [204, 404]);
    assert.deepEqual((await (await monitors(a)).json()).data.monitors, remaining);
  });

  const stateRequest = (action: "pause" | "resume") => (mid: string, token?: string, wid = id, body?: object) =>
    fetch(url + "/" + wid + "/monitors/" + mid + "/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: JSON.stringify(body),
    });

  const pause = stateRequest("pause");
  const resume = stateRequest("resume");

  await t.test("pause rejects malformed requests, viewers and foreign monitors", async () => {
    const before = (await (await monitors(a)).json()).data.monitors;
    const mid = before[0].id;
    const other = await Workspace.findOne({ ownerId: bob._id }).orFail();
    assert.equal((await pause(mid)).status, 401);
    assert.equal((await pause("bad", b)).status, 400);
    assert.equal((await pause(mid, b, "bad")).status, 400);
    assert.equal((await pause(mid, b, id, { enabled: true })).status, 400);
    assert.equal((await pause(mid, c)).status, 403);
    assert.equal((await pause(mid, signAccessToken(grace.id, grace.email))).status, 404);
    assert.equal((await pause(mid, b, other.id)).status, 404);
    assert.equal((await pause("000000000000000000000000", b)).status, 404);
    assert.deepEqual((await (await monitors(a)).json()).data.monitors, before);
  });

  await t.test("owner pause preserves settings, other monitors and the last check", async () => {
    const [target, ...others] = (await (await monitors(a)).json()).data.monitors;
    const lastCheckAt = new Date("2026-01-01T00:00:00Z");
    await Workspace.updateOne({ _id: id, "monitors._id": target.id },
      { $set: { "monitors.$.lastCheckAt": lastCheckAt } });
    const expected = { ...target, enabled: false, currentState: "PAUSED",
      lastCheckAt: lastCheckAt.toISOString(), configVersion: target.configVersion + 1 };
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await pause(target.id.toUpperCase(), a);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), { success: true, data: { monitor: expected } });
    }
    assert.deepEqual((await (await monitors(c)).json()).data.monitors, [expected, ...others]);
  });

  await t.test("concurrent admin pauses increment configVersion only once", async () => {
    const target = (await (await monitors(b)).json()).data.monitors[1];
    assert.equal(target.enabled, true);
    const expected = { ...target, enabled: false, currentState: "PAUSED", configVersion: target.configVersion + 1 };
    for (const response of await Promise.all([pause(target.id, b), pause(target.id, b)])) {
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).data.monitor, expected);
    }
    assert.deepEqual((await (await monitorDetail(target.id, c)).json()).data.monitor, expected);
  });

  await t.test("resume rejects malformed requests, viewers and foreign monitors", async () => {
    const before = (await (await monitors(a)).json()).data.monitors;
    const mid = before[0].id;
    const other = await Workspace.findOne({ ownerId: bob._id }).orFail();
    assert.equal((await resume(mid)).status, 401);
    assert.equal((await resume("bad", b)).status, 400);
    assert.equal((await resume(mid, b, "bad")).status, 400);
    assert.equal((await resume(mid, a, id, { enabled: false })).status, 400);
    assert.equal((await resume(mid, c)).status, 403);
    assert.equal((await resume(mid, signAccessToken(grace.id, grace.email))).status, 404);
    assert.equal((await resume(mid, b, other.id)).status, 404);
    assert.equal((await resume("000000000000000000000000", b)).status, 404);
    assert.deepEqual((await (await monitors(a)).json()).data.monitors, before);
  });

  await t.test("owner resume preserves settings, other monitors and the last check", async () => {
    const [target, ...others] = (await (await monitors(a)).json()).data.monitors;
    assert.equal(target.currentState, "PAUSED");
    assert.ok(target.lastCheckAt);
    const expected = { ...target, enabled: true, currentState: "UNKNOWN", configVersion: target.configVersion + 1 };
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await resume(target.id.toUpperCase(), a);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), { success: true, data: { monitor: expected } });
    }
    assert.deepEqual((await (await monitors(c)).json()).data.monitors, [expected, ...others]);
  });

  await t.test("concurrent admin resumes increment configVersion only once", async () => {
    const target = (await (await monitors(b)).json()).data.monitors[1];
    assert.equal(target.enabled, false);
    const expected = { ...target, enabled: true, currentState: "UNKNOWN", configVersion: target.configVersion + 1 };
    for (const response of await Promise.all([resume(target.id, b), resume(target.id, b)])) {
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).data.monitor, expected);
    }
    assert.deepEqual((await (await monitorDetail(target.id, c)).json()).data.monitor, expected);
  });
});
