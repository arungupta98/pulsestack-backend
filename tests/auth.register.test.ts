import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import bcrypt from "bcrypt";
import express from "express";
import { z } from "zod";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { validate } from "../src/middlewares/validate.middleware.js";
import { User } from "../src/models/user.model.js";

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI ||
  "mongodb://127.0.0.1:27017/pulsestack_test_register";

interface ApiResponse<T = unknown> {
  status: number;
  body: T;
}

interface ValidationErrorBody {
  success: boolean;
  message: string;
  errors: Array<{ field: string; message: string }>;
}

async function postJson<T = Record<string, unknown>>(
  baseUrl: string,
  path: string,
  payload: unknown
): Promise<ApiResponse<T>> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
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

describe("POST /api/v1/auth/register", () => {
  let server: Server;
  let baseUrl: string;

  before(async () => {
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
  });

  it("registers a new user with valid input, hashes password, and excludes passwordHash", async () => {
    const passwordWithSpaces = "  Strong Password 123!  ";
    const res = await postJson<{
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
    }>(baseUrl, "/api/v1/auth/register", {
      name: "  Arun Gupta  ",
      email: "  ARUN@Example.COM  ",
      password: passwordWithSpaces,
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.message, "User registered successfully");
    assert.ok(res.body.data.user.id);
    assert.equal(res.body.data.user.name, "Arun Gupta");
    assert.equal(res.body.data.user.email, "arun@example.com");
    assert.equal(res.body.data.user.avatarUrl, null);
    assert.ok(!Number.isNaN(Date.parse(res.body.data.user.createdAt)));
    assert.ok(!Number.isNaN(Date.parse(res.body.data.user.updatedAt)));
    assert.equal(res.body.data.user.passwordHash, undefined);
    assert.equal(res.body.data.user.password, undefined);

    const defaultQueried = await User.findById(res.body.data.user.id);
    assert.ok(defaultQueried);
    assert.equal(defaultQueried.name, "Arun Gupta");
    assert.equal(defaultQueried.email, "arun@example.com");
    assert.equal(defaultQueried.avatarUrl, null);
    assert.equal(defaultQueried.passwordHash, undefined);

    const withSecret = await User.findById(res.body.data.user.id).select(
      "+passwordHash"
    );
    assert.ok(withSecret);
    assert.match(withSecret.passwordHash, /^\$2[aby]\$12\$/);
    // Verify password was not trimmed before hashing
    assert.equal(
      await bcrypt.compare(passwordWithSpaces, withSecret.passwordHash),
      true
    );
    assert.equal(
      await bcrypt.compare(passwordWithSpaces.trim(), withSecret.passwordHash),
      false
    );

    // Verify serialization transform strips passwordHash even when selected
    const serialized = JSON.parse(JSON.stringify(withSecret)) as Record<
      string,
      unknown
    >;
    assert.equal(serialized.passwordHash, undefined);
    assert.equal(serialized.__v, undefined);
  });

  it("allows Unicode characters, spaces, and punctuation in names", async () => {
    const res = await postJson<{
      success: boolean;
      data: { user: { name: string } };
    }>(baseUrl, "/api/v1/auth/register", {
      name: "  José-María O'Connor 🎉  ",
      email: "unicode@example.com",
      password: "ValidPassword123",
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.name, "José-María O'Connor 🎉");
  });

  it("returns 400 when name is missing", async () => {
    const res = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        email: "user@example.com",
        password: "StrongPassword123",
      }
    );

    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.equal(res.body.message, "Validation failed");
    assert.deepEqual(res.body.errors, [
      { field: "name", message: "Name is required" },
    ]);
  });

  it("returns 400 when name is empty or whitespace-only", async () => {
    const res = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "     ",
        email: "user@example.com",
        password: "StrongPassword123",
      }
    );

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.errors, [
      { field: "name", message: "Name is required" },
    ]);
  });

  it("returns 400 when name is shorter than 2 characters or longer than 100 characters", async () => {
    const tooShort = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "A",
        email: "short@example.com",
        password: "StrongPassword123",
      }
    );
    assert.equal(tooShort.status, 400);
    assert.deepEqual(tooShort.body.errors, [
      { field: "name", message: "Name must be at least 2 characters" },
    ]);

    const tooLong = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "A".repeat(101),
        email: "long@example.com",
        password: "StrongPassword123",
      }
    );
    assert.equal(tooLong.status, 400);
    assert.deepEqual(tooLong.body.errors, [
      { field: "name", message: "Name must not exceed 100 characters" },
    ]);
  });

  it("returns 400 when email is missing", async () => {
    const res = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        password: "StrongPassword123",
      }
    );

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.errors, [
      { field: "email", message: "Email is required" },
    ]);
  });

  it("returns 400 when email format is invalid or exceeds 254 characters", async () => {
    const invalidFormat = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        email: "not-an-email",
        password: "StrongPassword123",
      }
    );

    assert.equal(invalidFormat.status, 400);
    assert.deepEqual(invalidFormat.body.errors, [
      { field: "email", message: "Invalid email address" },
    ]);

    const tooLongEmail = `${"a".repeat(245)}@example.com`;
    assert.ok(tooLongEmail.length > 254);
    const tooLongRes = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        email: tooLongEmail,
        password: "StrongPassword123",
      }
    );
    assert.equal(tooLongRes.status, 400);
    assert.deepEqual(tooLongRes.body.errors, [
      { field: "email", message: "Email must not exceed 254 characters" },
    ]);
  });

  it("returns 400 when password is missing", async () => {
    const res = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        email: "user@example.com",
      }
    );

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.errors, [
      { field: "password", message: "Password is required" },
    ]);
  });

  it("returns 400 when password is shorter than 8 characters and allows 8 characters", async () => {
    const tooShort = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        email: "shortpw@example.com",
        password: "Seven77",
      }
    );

    assert.equal(tooShort.status, 400);
    assert.deepEqual(tooShort.body.errors, [
      {
        field: "password",
        message: "Password must contain at least 8 characters",
      },
    ]);

    const exactMin = await postJson<{ success: boolean }>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        email: "eight88@example.com",
        password: "Eight888",
      }
    );
    assert.equal(exactMin.status, 201);
    assert.equal(exactMin.body.success, true);
  });

  it("enforces bcrypt 72-byte password limit for ASCII and multi-byte UTF-8", async () => {
    const tooLongAscii = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        email: "ascii73@example.com",
        password: "a".repeat(73),
      }
    );

    assert.equal(tooLongAscii.status, 400);
    assert.deepEqual(tooLongAscii.body.errors, [
      { field: "password", message: "Password must not exceed 72 bytes" },
    ]);

    // 19 4-byte emojis = 19 chars, 76 UTF-8 bytes (> 72 bytes)
    const tooLongMultibyte = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        email: "utf8@example.com",
        password: "🔐".repeat(19),
      }
    );

    assert.equal(tooLongMultibyte.status, 400);
    assert.deepEqual(tooLongMultibyte.body.errors, [
      { field: "password", message: "Password must not exceed 72 bytes" },
    ]);

    const exact72Bytes = await postJson<{ success: boolean }>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        email: "exact72@example.com",
        password: "a".repeat(72),
      }
    );

    assert.equal(exact72Bytes.status, 201);
    assert.equal(exact72Bytes.body.success, true);
  });

  it("returns 409 for duplicate email registration", async () => {
    const first = await postJson(baseUrl, "/api/v1/auth/register", {
      name: "Arun Gupta",
      email: "dup@example.com",
      password: "StrongPassword123",
    });
    assert.equal(first.status, 201);

    const second = await postJson<{ success: boolean; message: string }>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Another User",
        email: "dup@example.com",
        password: "AnotherStrongPassword123",
      }
    );
    assert.equal(second.status, 409);
    assert.deepEqual(second.body, {
      success: false,
      message: "Email is already registered",
    });
  });

  it("returns 409 for case-insensitive duplicate email registration", async () => {
    const first = await postJson(baseUrl, "/api/v1/auth/register", {
      name: "Arun Gupta",
      email: "CaseTest@Example.com",
      password: "StrongPassword123",
    });
    assert.equal(first.status, 201);

    const second = await postJson<{ success: boolean; message: string }>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        email: "  casetest@EXAMPLE.com ",
        password: "StrongPassword123",
      }
    );
    assert.equal(second.status, 409);
    assert.deepEqual(second.body, {
      success: false,
      message: "Email is already registered",
    });
  });

  it("handles concurrent registration requests with the same email safely", async () => {
    const [resA, resB] = await Promise.all([
      postJson<{ success: boolean; message: string }>(
        baseUrl,
        "/api/v1/auth/register",
        {
          name: "Arun One",
          email: "race@example.com",
          password: "StrongPassword123",
        }
      ),
      postJson<{ success: boolean; message: string }>(
        baseUrl,
        "/api/v1/auth/register",
        {
          name: "Arun Two",
          email: "RACE@example.com",
          password: "StrongPassword123",
        }
      ),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const conflictResponse = resA.status === 409 ? resA : resB;
    assert.deepEqual(conflictResponse.body, {
      success: false,
      message: "Email is already registered",
    });

    const userCount = await User.countDocuments({ email: "race@example.com" });
    assert.equal(userCount, 1);
  });

  it("rejects unexpected request fields with 400", async () => {
    const res = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: "Arun Gupta",
        email: "strict@example.com",
        password: "StrongPassword123",
        role: "admin",
        confirmPassword: "StrongPassword123",
      }
    );

    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.equal(res.body.message, "Validation failed");
    assert.deepEqual(res.body.errors, [
      { field: "role", message: "Unexpected field 'role' is not allowed" },
      {
        field: "confirmPassword",
        message: "Unexpected field 'confirmPassword' is not allowed",
      },
    ]);
  });

  it("rejects incorrect input data types with 400", async () => {
    const res = await postJson<ValidationErrorBody>(
      baseUrl,
      "/api/v1/auth/register",
      {
        name: 12345,
        email: true,
        password: ["StrongPassword123"],
      }
    );

    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.equal(res.body.message, "Validation failed");
    assert.deepEqual(res.body.errors, [
      { field: "name", message: "Name must be a string" },
      { field: "email", message: "Email must be a string" },
      { field: "password", message: "Password must be a string" },
    ]);
  });

  it("rejects malformed JSON payloads with 400", async () => {
    const response = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"name": "Arun", "email": ',
    });
    const body = (await response.json()) as {
      success: boolean;
      message: string;
    };

    assert.equal(response.status, 400);
    assert.deepEqual(body, {
      success: false,
      message: "Invalid JSON payload",
    });
  });

  it("returns 500 without leaking internal stack traces on database failure", async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    const consoleErrorMock = mock.method(console, "error", () => { });
    mock.method(User, "exists", async () => {
      throw new Error("Simulated MongoDB failure");
    });

    try {
      const res = await postJson<{
        success: boolean;
        message: string;
        stack?: string;
      }>(baseUrl, "/api/v1/auth/register", {
        name: "Arun Gupta",
        email: "dbfail@example.com",
        password: "StrongPassword123",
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

  it("enforces registration rate limiting with exact 429 response", async () => {
    const limitedApp = createApp({
      rateLimit: { max: 2, windowMs: 60_000 },
    });
    const { server: limitedServer, baseUrl: limitedUrl } =
      await startTestServer(limitedApp);

    try {
      const r1 = await postJson(limitedUrl, "/api/v1/auth/register", {
        name: "Rate One",
        email: "rl1@example.com",
        password: "StrongPassword123",
      });
      const r2 = await postJson(limitedUrl, "/api/v1/auth/register", {
        name: "Rate Two",
        email: "rl2@example.com",
        password: "StrongPassword123",
      });
      const r3 = await postJson<{ success: boolean; message: string }>(
        limitedUrl,
        "/api/v1/auth/register",
        {
          name: "Rate Three",
          email: "rl3@example.com",
          password: "StrongPassword123",
        }
      );

      assert.equal(r1.status, 201);
      assert.equal(r2.status, 201);
      assert.equal(r3.status, 429);
      assert.deepEqual(r3.body, {
        success: false,
        message: "Too many registration attempts. Please try again later.",
      });
    } finally {
      await stopTestServer(limitedServer);
    }
  });

  it("supports reusable params and query validation via validate middleware", async () => {
    const testApp = express();
    testApp.get(
      "/items/:id",
      validate({
        params: z.object({ id: z.string().regex(/^\d+$/, "Invalid id") }),
        query: z.object({ page: z.coerce.number().int().min(1) }),
      }),
      (req, res) => {
        res.json({ params: req.params, query: req.query });
      }
    );

    const { server: valServer, baseUrl: valUrl } =
      await startTestServer(testApp);

    try {
      const badRes = await fetch(`${valUrl}/items/abc?page=0`);
      assert.equal(badRes.status, 400);
      const badJson = (await badRes.json()) as ValidationErrorBody;
      assert.equal(badJson.success, false);
      assert.equal(badJson.message, "Validation failed");
      assert.equal(badJson.errors.length, 2);

      const okRes = await fetch(`${valUrl}/items/42?page=2`);
      assert.equal(okRes.status, 200);
      const okJson = (await okRes.json()) as {
        params: { id: string };
        query: { page: number };
      };
      assert.deepEqual(okJson, { params: { id: "42" }, query: { page: 2 } });
    } finally {
      await stopTestServer(valServer);
    }
  });
});
