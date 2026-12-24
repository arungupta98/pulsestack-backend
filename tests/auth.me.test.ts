import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { User } from "../src/models/user.model.js";

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI ||
  "mongodb://127.0.0.1:27017/pulsestack_test_me";
const TEST_JWT_SECRET = "test-jwt-secret-for-pulsestack-me";

async function requestJson<T = Record<string, unknown>>(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; headers: Headers; body: T }> {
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
  return { status: response.status, headers: response.headers, body };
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

async function registerAndLogin(
  baseUrl: string,
  email = "arun@example.com",
  name = "Arun Gupta"
): Promise<{
  token: string;
  user: {
    id: string;
    name: string;
    email: string;
    avatarUrl: string | null;
    createdAt: string;
    updatedAt: string;
  };
}> {
  const reg = await requestJson(baseUrl, "/api/v1/auth/register", {
    method: "POST",
    body: {
      name,
      email,
      password: "StrongPassword123",
    },
  });
  assert.equal(reg.status, 201);

  const login = await requestJson<{
    data: {
      token: string;
      user: {
        id: string;
        name: string;
        email: string;
        avatarUrl: string | null;
        createdAt: string;
        updatedAt: string;
      };
    };
  }>(baseUrl, "/api/v1/auth/login", {
    method: "POST",
    body: {
      email,
      password: "StrongPassword123",
    },
  });
  assert.equal(login.status, 200);
  return login.body.data;
}

describe("GET /api/v1/auth/me", () => {
  let server: Server;
  let baseUrl: string;
  const previousJwtSecret = process.env.JWT_SECRET;

  before(async () => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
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
    mock.restoreAll();
    await User.deleteMany({});
  });

  after(async () => {
    mock.restoreAll();
    await User.deleteMany({});
    await stopTestServer(server);
    await disconnectDatabase();
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousJwtSecret;
    }
  });

  it("returns 200 with current user, Cache-Control: no-store, and excludes passwordHash", async () => {
    const { token, user } = await registerAndLogin(baseUrl);

    const res = await requestJson<{
      success: boolean;
      message: string;
      data: {
        user: {
          id: string;
          name: string;
          email: string;
          avatarUrl: string | null;
          createdAt: string;
          updatedAt: string;
          passwordHash?: string;
          password?: string;
        };
      };
    }>(baseUrl, "/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.body.success, true);
    assert.equal(res.body.message, "User fetched successfully");
    assert.deepEqual(res.body.data.user, {
      id: user.id,
      name: "Arun Gupta",
      email: "arun@example.com",
      avatarUrl: null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    });
    assert.equal(res.body.data.user.passwordHash, undefined);
    assert.equal(res.body.data.user.password, undefined);
  });

  it("returns 401 when access token is missing or not a Bearer token", async () => {
    const missing = await requestJson<{
      success: boolean;
      code: string;
      message: string;
    }>(baseUrl, "/api/v1/auth/me");

    assert.equal(missing.status, 401);
    assert.deepEqual(missing.body, {
      success: false,
      code: "AUTH_TOKEN_MISSING",
      message: "Authentication required",
    });

    const nonBearer = await requestJson<{
      success: boolean;
      code: string;
      message: string;
    }>(baseUrl, "/api/v1/auth/me", {
      headers: { Authorization: "Basic dXNlcjpwYXNz" },
    });

    assert.equal(nonBearer.status, 401);
    assert.equal(nonBearer.body.code, "AUTH_TOKEN_MISSING");
  });

  it("returns 401 when access token is invalid or malformed", async () => {
    const invalid = await requestJson<{
      success: boolean;
      code: string;
      message: string;
    }>(baseUrl, "/api/v1/auth/me", {
      headers: { Authorization: "Bearer not.a.valid.jwt" },
    });

    assert.equal(invalid.status, 401);
    assert.deepEqual(invalid.body, {
      success: false,
      code: "AUTH_TOKEN_INVALID",
      message: "Invalid authentication token",
    });

    const badSubToken = jwt.sign(
      { sub: "not-an-object-id", email: "arun@example.com", tokenType: "access" },
      TEST_JWT_SECRET,
      { algorithm: "HS256", expiresIn: "15m" }
    );
    const badSub = await requestJson<{
      success: boolean;
      code: string;
      message: string;
    }>(baseUrl, "/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${badSubToken}` },
    });

    assert.equal(badSub.status, 401);
    assert.equal(badSub.body.code, "AUTH_TOKEN_INVALID");
  });

  it("returns 401 with AUTH_TOKEN_EXPIRED when access token is expired", async () => {
    const { user } = await registerAndLogin(baseUrl);
    const expiredToken = jwt.sign(
      { sub: user.id, email: user.email, tokenType: "access" },
      TEST_JWT_SECRET,
      { algorithm: "HS256", expiresIn: -10 }
    );

    const res = await requestJson<{
      success: boolean;
      code: string;
      message: string;
    }>(baseUrl, "/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });

    assert.equal(res.status, 401);
    assert.deepEqual(res.body, {
      success: false,
      code: "AUTH_TOKEN_EXPIRED",
      message: "Access token has expired",
    });
  });

  it("returns 401 when access token is tampered, signed with wrong secret, or uses alg none", async () => {
    const { token } = await registerAndLogin(baseUrl);

    // Tamper payload portion of valid JWT
    const parts = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ sub: "000000000000000000000000", email: "evil@x.com", tokenType: "access" })
    ).toString("base64url");
    const tamperedJwt = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    const tamperedRes = await requestJson<{
      success: boolean;
      code: string;
    }>(baseUrl, "/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${tamperedJwt}` },
    });
    assert.equal(tamperedRes.status, 401);
    assert.equal(tamperedRes.body.code, "AUTH_TOKEN_INVALID");

    // Wrong secret
    const wrongSecretToken = jwt.sign(
      { sub: "507f1f77bcf86cd799439011", email: "arun@example.com", tokenType: "access" },
      "completely-wrong-secret",
      { algorithm: "HS256" }
    );
    const wrongSecretRes = await requestJson<{
      success: boolean;
      code: string;
    }>(baseUrl, "/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${wrongSecretToken}` },
    });
    assert.equal(wrongSecretRes.status, 401);
    assert.equal(wrongSecretRes.body.code, "AUTH_TOKEN_INVALID");

    // alg: none attack
    const algNoneHeader = Buffer.from(
      JSON.stringify({ alg: "none", typ: "JWT" })
    ).toString("base64url");
    const algNoneRes = await requestJson<{
      success: boolean;
      code: string;
    }>(baseUrl, "/api/v1/auth/me", {
      headers: {
        Authorization: `Bearer ${algNoneHeader}.${tamperedPayload}.`,
      },
    });
    assert.equal(algNoneRes.status, 401);
    assert.equal(algNoneRes.body.code, "AUTH_TOKEN_INVALID");
  });

  it("returns 401 when a refresh token is used instead of an access token", async () => {
    const { user } = await registerAndLogin(baseUrl);
    const refreshToken = jwt.sign(
      { sub: user.id, email: user.email, tokenType: "refresh" },
      TEST_JWT_SECRET,
      { algorithm: "HS256", expiresIn: "7d" }
    );

    const res = await requestJson<{
      success: boolean;
      code: string;
      message: string;
    }>(baseUrl, "/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${refreshToken}` },
    });

    assert.equal(res.status, 401);
    assert.deepEqual(res.body, {
      success: false,
      code: "AUTH_INVALID_TOKEN_TYPE",
      message: "Refresh tokens cannot be used as access tokens",
    });
  });

  it("returns 401 when the authenticated user has been deleted", async () => {
    const { token, user } = await registerAndLogin(baseUrl);
    await User.findByIdAndDelete(user.id);

    const res = await requestJson<{
      success: boolean;
      code: string;
      message: string;
    }>(baseUrl, "/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });

    assert.equal(res.status, 401);
    assert.deepEqual(res.body, {
      success: false,
      code: "AUTH_USER_NOT_FOUND",
      message: "Authentication required",
    });
  });

  it("returns up-to-date user information after database updates", async () => {
    const { token, user } = await registerAndLogin(baseUrl);

    await User.findByIdAndUpdate(
      user.id,
      {
        name: "Arun Kumar Gupta",
        avatarUrl: "https://cdn.example.com/avatar.png",
      },
      { returnDocument: "after" }
    );

    const res = await requestJson<{
      success: boolean;
      data: {
        user: {
          id: string;
          name: string;
          email: string;
          avatarUrl: string | null;
          updatedAt: string;
        };
      };
    }>(baseUrl, "/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.name, "Arun Kumar Gupta");
    assert.equal(
      res.body.data.user.avatarUrl,
      "https://cdn.example.com/avatar.png"
    );
    assert.notEqual(res.body.data.user.updatedAt, user.updatedAt);
  });

  it("returns 500 without leaking internal stack traces on database failure", async () => {
    const { token } = await registerAndLogin(baseUrl);
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    const consoleErrorMock = mock.method(console, "error", () => { });
    mock.method(User, "findById", async () => {
      throw new Error("Simulated MongoDB read failure");
    });

    try {
      const res = await requestJson<{
        success: boolean;
        message: string;
        stack?: string;
      }>(baseUrl, "/api/v1/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      });

      assert.equal(res.status, 500);
      assert.deepEqual(res.body, {
        success: false,
        message: "Internal server error",
      });
      assert.equal(res.body.stack, undefined);
      assert.equal(consoleErrorMock.mock.callCount(), 1);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
