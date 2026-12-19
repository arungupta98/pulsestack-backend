import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { Session } from "../src/models/session.model.js";
import { User } from "../src/models/user.model.js";

test("refresh rotation, replay, CSRF, expiry and per-login logout", async (t) => {
  process.env.JWT_SECRET = "test-only-session-secret";
  const origin = "http://localhost:5173";
  await connectDatabase(process.env.TEST_MONGODB_URI ||
    "mongodb://127.0.0.1:27017/pulsestack_test_session");
  const server = createApp({ corsOrigin: origin }).listen(0, "127.0.0.1");
  t.after(async () => {
    server.close();
    await Session.deleteMany({});
    await User.deleteMany({});
    await disconnectDatabase();
  });
  await once(server, "listening");
  const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/v1/auth/";
  const credentials = { email: "session@example.com", password: "SessionTest123" };
  const post = (path: string, cookie = "", body?: object, source = origin) =>
    fetch(url + path, {
      method: "POST",
      headers: { Origin: source, Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  function readCookie(response: Response) {
    const header = response.headers.get("set-cookie")!;
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Strict/);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return header.split(";")[0];
  }
  const login = async () => readCookie(await post("login", "", credentials));
  assert.equal((await post("register", "", { ...credentials, name: "Test User" })).status, 201);
  const first = await login();
  const second = await login();
  assert.equal((await post("refresh")).status, 401);
  assert.equal((await post("refresh", first, undefined, "https://other.example")).status, 403);
  const rotated = await post("refresh", first);
  assert.equal(rotated.status, 200);
  const current = readCookie(rotated);
  assert.notEqual(current, first);
  const { data } = await rotated.json();
  assert.deepEqual(Object.keys(data).sort(), ["token", "user"]);
  assert.equal((await fetch(url + "me", {
    headers: { Authorization: "Bearer " + data.token },
  })).status, 200);
  assert.equal((await post("refresh", first)).status, 401);
  assert.equal((await post("refresh", current)).status, 401);
  const logout = await post("logout", second);
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get("set-cookie")!, /ps_refresh=;/);
  assert.equal((await post("refresh", second)).status, 401);
  assert.equal((await post("logout")).status, 204);
  const race = await login();
  const results = await Promise.all([post("refresh", race), post("refresh", race)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 401]);
  assert.equal((await post("refresh", readCookie(results.find(r => r.ok)!))).status, 401);
  const expired = await login();
  await Session.updateMany({}, { expiresAt: new Date(0) });
  assert.equal((await post("refresh", expired)).status, 401);
});
