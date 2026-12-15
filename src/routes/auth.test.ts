import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, describe } from "node:test";
import { Hono } from "hono";
import { eq } from "drizzle-orm";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (auth -> db) opens it.
import { authed, cleanup, db, signIn } from "./test-fixtures.js";
import { authRoutes } from "./auth.js";
import { user } from "../db/auth-schema.js";
import type { AuthEnv, AuthedEnv } from "../middleware/session.js";

after(cleanup);

// The auth routes run their own better-auth calls in-process; only the
// guestOnly guards need a session (or the absence of one) on the context.
const guest = new Hono<AuthEnv>().route("/", authRoutes);
const signedIn = authed().route("/", authRoutes);

function location(res: Response): string {
  const loc = res.headers.get("Location");
  assert.ok(loc, "response has a Location header");
  return loc;
}

async function post(
  p: string,
  fields: Record<string, string>,
  app = guest,
): Promise<Response> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return await app.request(`http://localhost${p}`, { method: "POST", body: form });
}

const PASSWORD = "hunter22!";

/** A fresh identity — better-auth rejects duplicate emails. */
function freshEmail(): string {
  return `${randomUUID()}@example.com`;
}

/** Register through the real route; returns the email the account got. */
async function register(): Promise<string> {
  const email = freshEmail();
  const res = await post("/register", { email, password: PASSWORD, confirm: PASSWORD });
  assert.equal(res.status, 303, "registration signs the user in");
  return email;
}

const usersWith = (email: string) =>
  db.select().from(user).where(eq(user.email, email)).all();

describe("authRoutes", () => {
  describe("GET /", () => {
    test("sends everyone to the dashboard", async () => {
      const res = await guest.request("http://localhost/");
      assert.equal(res.status, 302);
      assert.equal(res.headers.get("Location"), "/home");
    });
  });

  describe("GET /login", () => {
    test("renders the sign-in form for guests", async () => {
      const res = await guest.request("http://localhost/login");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<h1>Sign in</h1>"));
      assert.ok(html.includes('action="/login"'));
    });

    test("signed-in users bounce to the dashboard", async () => {
      signIn();
      const res = await signedIn.request("http://localhost/login");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "/home");
    });
  });

  describe("GET /register", () => {
    test("renders the form for guests", async () => {
      const res = await guest.request("http://localhost/register");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<h1>Create account</h1>"));
      assert.ok(html.includes('action="/register"'));
    });

    test("signed-in users bounce to the dashboard", async () => {
      signIn();
      const res = await signedIn.request("http://localhost/register");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "/home");
    });
  });

  describe("POST /register", () => {
    test("creates the account and hands back a session cookie", async () => {
      const email = freshEmail();
      const res = await post("/register", {
        email,
        password: PASSWORD,
        confirm: PASSWORD,
      });

      assert.equal(res.status, 303);
      assert.equal(location(res), "/home");
      assert.ok(res.headers.getSetCookie().length > 0, "a session cookie was set");
      assert.equal(usersWith(email).length, 1);
    });

    test("passwords that don't match never create an account", async () => {
      const email = freshEmail();
      const res = await post("/register", {
        email,
        password: PASSWORD,
        confirm: `${PASSWORD}x`,
      });

      assert.equal(res.status, 400);
      const html = await res.text();
      assert.ok(html.includes("Passwords do not match"));
      assert.ok(html.includes('role="alert"'), "the error is rendered on the form");
      assert.equal(usersWith(email).length, 0, "better-auth was never called");
    });

    test("a duplicate email is rejected with the error on the form", async () => {
      const email = await register();

      const res = await post("/register", {
        email,
        password: PASSWORD,
        confirm: PASSWORD,
      });

      assert.equal(res.status, 400);
      const html = await res.text();
      const alert = /<p class="error" role="alert">([^<]*)<\/p>/.exec(html);
      assert.ok(alert, "the error is rendered on the form");
      // better-auth's own message, passed through authError.
      assert.match(alert[1], /already exists/i);
      assert.equal(usersWith(email).length, 1, "still exactly one account");
    });
  });

  describe("POST /login", () => {
    test("the right credentials sign the user in", async () => {
      const email = await register();

      const res = await post("/login", { email, password: PASSWORD });
      assert.equal(res.status, 303);
      assert.equal(location(res), "/home");
      assert.ok(res.headers.getSetCookie().length > 0, "a session cookie was set");
    });

    test("a wrong password renders the error with a 401", async () => {
      const email = await register();

      const res = await post("/login", { email, password: "not-the-password" });
      assert.equal(res.status, 401);
      const html = await res.text();
      const alert = /<p class="error" role="alert">([^<]*)<\/p>/.exec(html);
      assert.ok(alert, "the error is rendered on the form");
      // better-auth's own message, passed through authError.
      assert.match(alert[1], /invalid email or password/i);
      assert.ok(html.includes("<h1>Sign in</h1>"), "still the sign-in form");
    });

    test("missing fields render the error without a session", async () => {
      const res = await post("/login", { password: PASSWORD });
      assert.equal(res.status, 400);
      const html = await res.text();
      const alert = /<p class="error" role="alert">([^<]*)<\/p>/.exec(html);
      assert.ok(alert, "the error is rendered on the form");
      assert.match(alert[1], /\S/, "better-auth sent a message");
      assert.equal(res.headers.getSetCookie().length, 0, "no session was created");
    });
  });

  describe("POST /logout", () => {
    test("ends up back at the login form", async () => {
      const res = await post("/logout", {});
      assert.equal(res.status, 303);
      assert.equal(location(res), "/login");
    });
  });
});
