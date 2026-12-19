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
  const [alice, bob] = await User.create(["Alice", "Bob"].map(name => ({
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

  await t.test("enforces the three-owner-slot limit under concurrent writes", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) =>
      request(b, { name: "Team " + i })));
    assert.deepEqual(results.map(r => r.status).sort(), [201, 201, 201, 409, 409, 409]);
    assert.equal((await (await request(b)).json()).data.workspaces.length, 4);
    assert.equal((await (await request(a)).json()).data.workspaces.length, 1);
  });
});
