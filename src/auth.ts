import { betterAuth } from 'better-auth';
import type { Context } from 'hono';
import { db } from './db/client.js';

/**
 * The better-auth options, exported so tests can build a rate-limited
 * twin from the exact same configuration.
 */
export const authOptions = {
  baseURL: process.env.BETTER_AUTH_URL ?? `http://localhost:${process.env.PORT ?? 3000}`,
  // better-auth 403s any state-changing request whose Origin isn't
  // trusted; the baseURL's origin counts automatically, everything
  // else must be listed. Covers local browsing (dev on :3000, nginx
  // on :80). TRUSTED_ORIGINS (comma-separated) is the escape hatch —
  // e.g. the domain, once it exists.
  trustedOrigins: [
    'http://localhost',
    'http://localhost:3000',
    'http://127.0.0.1',
    'http://127.0.0.1:3000',
    ...(process.env.TRUSTED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean) ?? []),
  ],
  database: db,
  // Preserve the existing snake_case auth columns from the pre-Reylo schema.
  user: {
    fields: {
      emailVerified: 'email_verified',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
  },
  session: {
    fields: {
      expiresAt: 'expires_at',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      ipAddress: 'ip_address',
      userAgent: 'user_agent',
      userId: 'user_id',
    },
  },
  account: {
    fields: {
      accountId: 'account_id',
      providerId: 'provider_id',
      userId: 'user_id',
      accessToken: 'access_token',
      refreshToken: 'refresh_token',
      idToken: 'id_token',
      accessTokenExpiresAt: 'access_token_expires_at',
      refreshTokenExpiresAt: 'refresh_token_expires_at',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
  },
  verification: {
    fields: {
      expiresAt: 'expires_at',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
  },
  emailAndPassword: {
    enabled: true,
  },
  advanced: {
    database: {
      // Reylo owns the schema and runs migrations at startup. Better Auth's
      // schema check would otherwise run at module import time, before initDb().
      validateSchema: false,
    },
    ipAddress: {
      // Rate-limit keys come from nginx's x-real-ip, which it replaces on
      // every request — not x-forwarded-for, whose first hop is whatever
      // the client chose to send (rotating it would reset the bucket).
      ipAddressHeaders: ["x-real-ip"],
    },
  },
};

export const auth = betterAuth(authOptions);


/**
 * Forward a form submission to a better-auth endpoint as a sub-request.
 * Only origin/cookie/user-agent (plus nginx's x-real-ip, which is what
 * better-auth keys rate limits on) pass through — better-auth owns
 * validation, credential checks, rate limiting (keyed by that IP) and
 * the session cookie.
 */
export const authRequest = (c: Context, path: string, payload: unknown): Promise<Response> => {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  for (const name of ['origin', 'cookie', 'user-agent', 'x-real-ip'] as const) {
    const value = c.req.header(name);
    if (value) headers[name] = value;
  }

  return auth.handler(
    new Request(new URL(path, c.req.url), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    })
  );
};

/** Turn better-auth's error body into a message fit for the page. */
export const authError = async (res: Response): Promise<string> => {
  try {
    const data = (await res.json()) as { message?: string };
    return data.message ?? 'Something went wrong';
  } catch {
    return 'Something went wrong';
  }
};

/** Post/Redirect/Get: 303 + whatever Set-Cookie headers better-auth returned. */
export const redirectWithCookies = (c: Context, location: string, from: Response) => {
  c.header('Location', location);
  for (const cookie of from.headers.getSetCookie()) {
    c.header('Set-Cookie', cookie, { append: true });
  }
  return c.body(null, 303);
};


/** Parses a request body into semi-typed responses */
export const parseAuthBody = async (c: Context): Promise<Record<string, string>> => {
  return c.req.parseBody<Record<string, string>>();
}