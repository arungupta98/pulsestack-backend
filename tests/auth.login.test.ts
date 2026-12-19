import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import express from "express";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { User } from "../src/models/user.model.js";

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI ||
  "mongodb://127.0.0.1:27017/pulsestack_test_login";

async function requestJson<T = Record<string, unknown>>(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
      ...options.headers,
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const body = (await response.json()) as T;
  return { status: response.status, body };
}

function startTestServer(
  app: ReturnType<typeof express>
): Promise<{ server: Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`,
      });
    });
  });
}

function stopTestServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe("POST /api/v1/auth/login and GET /api/v1/auth/me", () => {
  let server: Server;
  let baseUrl: string;
  const previousJwtSecret = process.env.JWT_SECRET;

  before(async () => {
    process.env.JWT_SECRET = "test-jwt-secret-for-pulsestack";
    await connectDatabase(TEST_MONGODB_URI);
    await User.init();

    const app = createApp({
      rateLimit: { max: 100, windowMs: 60_000 },
    });
    const started = await startTestServer(app);
    server = started.server;
    baseUrl = started.baseUrl;
  });

  beforeEach(async () => {
    await User.deleteMany({});
  });

  after(async () => {
    await User.deleteMany({});
    await stopTestServer(server);
    await disconnectDatabase();
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousJwtSecret;
    }
  });

  it("logs in an existing user with case-insensitive email and returns a JWT and full user profile", async () => {
    const reg = await requestJson(baseUrl, "/api/v1/auth/register", {
      method: "POST",
      body: {
        name: "Arun Gupta",
        email: "alex@acme.dev",
        password: "StrongPassword123",
      },
    });
    assert.equal(reg.status, 201);

    const loginRes = await requestJson<{
      success: boolean;
      message: string;
      data: {
        token: string;
        user: {
          id: string;
          name: string;
          email: string;
          avatarUrl: string | null;
          createdAt: string;
          updatedAt: string;
          passwordHash?: string;
        };
      };
    }>(baseUrl, "/api/v1/auth/login", {
      method: "POST",
      body: {
        email: "  ALEX@acme.DEV ",
        password: "StrongPassword123",
      },
    });

    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.success, true);
    assert.equal(loginRes.body.message, "Signed in successfully");
    assert.ok(loginRes.body.data.token.split(".").length === 3);
    assert.equal(loginRes.body.data.user.name, "Arun Gupta");
    assert.equal(loginRes.body.data.user.email, "alex@acme.dev");
    assert.equal(loginRes.body.data.user.avatarUrl, null);
    assert.equal(loginRes.body.data.user.passwordHash, undefined);

    const meRes = await requestJson<{
      success: boolean;
      data: { user: { id: string; name: string; email: string } };
    }>(baseUrl, "/api/v1/auth/me", {
      headers: {
        Authorization: `Bearer ${loginRes.body.data.token}`,
      },
    });

    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.success, true);
    assert.equal(meRes.body.data.user.name, "Arun Gupta");
    assert.equal(meRes.body.data.user.email, "alex@acme.dev");
    assert.equal(meRes.body.data.user.id, loginRes.body.data.user.id);
  });

  it("returns 401 for wrong password or unknown email", async () => {
    await requestJson(baseUrl, "/api/v1/auth/register", {
      method: "POST",
      body: {
        name: "Arun Gupta",
        email: "alex@acme.dev",
        password: "StrongPassword123",
      },
    });

    const wrongPw = await requestJson<{ success: boolean; message: string }>(
      baseUrl,
      "/api/v1/auth/login",
      {
        method: "POST",
        body: {
          email: "alex@acme.dev",
          password: "WrongPassword123",
        },
      }
    );
    assert.equal(wrongPw.status, 401);
    assert.deepEqual(wrongPw.body, {
      success: false,
      message: "Email or password is incorrect",
    });

    const unknownEmail = await requestJson<{
      success: boolean;
      message: string;
    }>(baseUrl, "/api/v1/auth/login", {
      method: "POST",
      body: {
        email: "nobody@acme.dev",
        password: "StrongPassword123",
      },
    });
    assert.equal(unknownEmail.status, 401);
    assert.deepEqual(unknownEmail.body, {
      success: false,
      message: "Email or password is incorrect",
    });

    const tooLongPw = await requestJson<{ success: boolean; message: string }>(
      baseUrl,
      "/api/v1/auth/login",
      {
        method: "POST",
        body: {
          email: "alex@acme.dev",
          password: "a".repeat(80),
        },
      }
    );
    assert.equal(tooLongPw.status, 401);
    assert.deepEqual(tooLongPw.body, {
      success: false,
      message: "Email or password is incorrect",
    });
  });

  it("returns 400 when login fields are missing, invalid, or include unexpected keys", async () => {
    const res = await requestJson<{
      success: boolean;
      message: string;
      errors: Array<{ field: string; message: string }>;
    }>(baseUrl, "/api/v1/auth/login", {
      method: "POST",
      body: {
        email: "invalid-email",
        password: "",
        extra: "not-allowed",
      },
    });

    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.equal(res.body.message, "Validation failed");
    assert.deepEqual(res.body.errors, [
      { field: "email", message: "Invalid email address" },
      { field: "password", message: "Password is required" },
      { field: "extra", message: "Unexpected field 'extra' is not allowed" },
    ]);
  });

  it("returns 401 on GET /api/v1/auth/me without or with invalid token", async () => {
    const missingToken = await requestJson<{
      success: boolean;
      message: string;
    }>(baseUrl, "/api/v1/auth/me");
    assert.equal(missingToken.status, 401);
    assert.equal(missingToken.body.success, false);

    const badToken = await requestJson<{ success: boolean; message: string }>(
      baseUrl,
      "/api/v1/auth/me",
      {
        headers: {
          Authorization: "Bearer invalid.jwt.token",
        },
      }
    );
    assert.equal(badToken.status, 401);
    assert.equal(badToken.body.success, false);
  });
});
