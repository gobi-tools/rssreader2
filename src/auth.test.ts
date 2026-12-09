import assert from "node:assert/strict";
import test, { after, describe } from "node:test";
import { Hono } from "hono";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (auth -> db) opens it.
import { cleanup } from "./routes/test-fixtures.js";
import {
  auth,
  authError,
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
      assert.equal(captured.headers.get("x-forwarded-for"), "203.0.113.9");
      // Everything else is stripped.
      assert.equal(captured.headers.get("referer"), null);
      assert.equal(captured.headers.get("x-evil"), null);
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
