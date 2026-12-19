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
  const [alice, bob, carol, dan, eve, fred] = await User.create(["Alice", "Bob", "Carol", "Dan", "Eve", "Fred"].map(name => ({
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

  await t.test("allows viewers and admins to read but only the owner to rename", async () => {
    for (const role of ["viewer", "admin"]) {
      await Workspace.updateOne({ _id: id, "members.userId": bob._id },
        { $set: { "members.$.role": role } });
      const read = await detail(id, b);
      assert.equal(read.status, 200);
      assert.equal(read.headers.get("cache-control"), "no-store");
      assert.equal((await read.json()).data.workspace.role, role);
      assert.equal((await detail(id, b, { name: "Forbidden" })).status, 403);
    }
    assert.equal((await detail(id, a).then(r => r.json())).data.workspace.name, "Example team");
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
});
