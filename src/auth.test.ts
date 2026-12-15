import assert from "node:assert/strict";
import test, { after, describe } from "node:test";
import { Hono } from "hono";
import { betterAuth } from "better-auth";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (auth -> db) opens it.
import { cleanup } from "./routes/test-fixtures.js";
import {
  auth,
  authError,
  authOptions,
  authRequest,
  parseAuthBody,
  redirectWithCookies,
} from "./auth.js";

after(cleanup);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("auth helpers", () => {
  describe("authError", () => {
    test("extracts the message better-auth sent", async () => {
      assert.equal(
        await authError(json({ message: "Invalid email or password" }, 401)),
        "Invalid email or password",
      );
    });

    test("falls back when the body has no message", async () => {
      assert.equal(await authError(json({ code: "ERROR" }, 400)), "Something went wrong");
    });

    test("falls back when the body is not JSON at all", async () => {
      const html = new Response("<html>oops</html>", {
        status: 500,
        headers: { "content-type": "text/html" },
      });
      assert.equal(await authError(html), "Something went wrong");
      assert.equal(await authError(new Response("", { status: 500 })), "Something went wrong");
    });
  });

  describe("authRequest", () => {
    test("forwards only the documented headers to the endpoint", async () => {
      const original = auth.handler;
      let captured: Request | undefined;
      auth.handler = async (req: Request) => {
        captured = req;
        return new Response("ok");
      };

      try {
        const payload = { email: "reader@example.com", password: "secret" };
        const app = new Hono().post("/submit", (c) =>
          authRequest(c, "/sign-in/email", payload),
        );
        const res = await app.request("http://localhost/submit", {
          method: "POST",
          headers: {
            origin: "http://localhost",
            cookie: "session=abc",
            "user-agent": "node-test",
            "x-forwarded-for": "203.0.113.9",
            "x-real-ip": "198.51.100.5",
            referer: "http://localhost/login",
            "x-evil": "nope",
          },
          body: JSON.stringify(payload),
        });
        assert.equal(res.status, 200);
      } finally {
        auth.handler = original;
      }

      assert.ok(captured, "auth.handler was called");
      assert.equal(captured.method, "POST");
      assert.equal(new URL(captured.url).pathname, "/sign-in/email");
      assert.equal(captured.headers.get("content-type"), "application/json");
      // Passed through: origin, cookie, user-agent and the client IP.
      assert.equal(captured.headers.get("origin"), "http://localhost");
      assert.equal(captured.headers.get("cookie"), "session=abc");
      assert.equal(captured.headers.get("user-agent"), "node-test");
      assert.equal(captured.headers.get("x-real-ip"), "198.51.100.5");
      // Everything else is stripped — x-forwarded-for in particular, its
      // first hop is whatever the client chose to send.
      assert.equal(captured.headers.get("referer"), null);
      assert.equal(captured.headers.get("x-evil"), null);
      assert.equal(captured.headers.get("x-forwarded-for"), null);
      assert.deepEqual(await captured.json(), {
        email: "reader@example.com",
        password: "secret",
      });
    });

    test("omits headers the client did not send", async () => {
      const original = auth.handler;
      let captured: Request | undefined;
      auth.handler = async (req: Request) => {
        captured = req;
        return new Response("ok");
      };

      try {
        const app = new Hono().post("/submit", (c) =>
          authRequest(c, "/sign-up/email", { email: "new@example.com" }),
        );
        await app.request("http://localhost/submit", { method: "POST" });
      } finally {
        auth.handler = original;
      }

      assert.ok(captured, "auth.handler was called");
      assert.equal(captured.headers.get("origin"), null);
      assert.equal(captured.headers.get("cookie"), null);
      assert.equal(captured.headers.get("x-forwarded-for"), null);
    });
  });

  describe("rate limiting", () => {
    test("keys on the real IP even when X-Forwarded-For is forged", async () => {
      // Production turns rate limiting on by default; the suite runs with
      // it off, so build a twin from the same options with it enabled.
      // Sign-in allows three attempts per 10 seconds per IP.
      const rateLimited = betterAuth({
        ...authOptions,
        rateLimit: { enabled: true },
      });
      const attempt = (forwardedFor: string, realIp: string) =>
        rateLimited.handler(
          new Request(new URL("/api/auth/sign-in/email", authOptions.baseURL), {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: new URL(authOptions.baseURL).origin,
              "x-forwarded-for": forwardedFor,
              "x-real-ip": realIp,
            },
            body: JSON.stringify({
              email: "nobody@example.com",
              password: "wrong",
            }),
          }),
        );

      // Same real IP, a fresh forged X-Forwarded-For on every attempt:
      // all four must land in the same bucket.
      for (let i = 0; i < 3; i++) {
        const res = await attempt(`198.51.100.${i}`, "203.0.113.7");
        assert.notEqual(res.status, 429, `attempt ${i + 1} must be allowed`);
      }
      const blocked = await attempt("198.51.100.99", "203.0.113.7");
      assert.equal(blocked.status, 429, "the fourth attempt is blocked");

      // A different real IP still has its own bucket.
      const other = await attempt("198.51.100.1", "203.0.113.8");
      assert.notEqual(other.status, 429, "another IP is unaffected");
    });
  });

  describe("redirectWithCookies", () => {
    test("303s to the location and carries every Set-Cookie along", async () => {
      const from = new Response(null, { status: 200 });
      from.headers.append("Set-Cookie", "session=abc; Path=/; HttpOnly");
      from.headers.append("Set-Cookie", "preferred=dark; Path=/");

      const app = new Hono().get("/login", (c) =>
        redirectWithCookies(c, "/home", from),
      );
      const res = await app.request("http://localhost/login");

      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "/home");
      assert.deepEqual(res.headers.getSetCookie(), [
        "session=abc; Path=/; HttpOnly",
        "preferred=dark; Path=/",
      ]);
      assert.equal(await res.text(), "");
    });

    test("works with a source response that set no cookies", async () => {
      const app = new Hono().get("/login", (c) =>
        redirectWithCookies(c, "/home", new Response(null, { status: 200 })),
      );
      const res = await app.request("http://localhost/login");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "/home");
      assert.deepEqual(res.headers.getSetCookie(), []);
    });
  });

  describe("parseAuthBody", () => {
    test("returns form fields as strings", async () => {
      const app = new Hono().post("/submit", async (c) =>
        c.json(await parseAuthBody(c)),
      );
      const form = new FormData();
      form.set("email", "reader@example.com");
      form.set("remember", "on");
      const res = await app.request("http://localhost/submit", {
        method: "POST",
        body: form,
      });
      assert.deepEqual(await res.json(), {
        email: "reader@example.com",
        remember: "on",
      });
    });
  });
});
