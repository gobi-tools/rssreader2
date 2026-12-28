import type { MiddlewareHandler } from 'hono';
import { auth } from '../auth.js';
import { db } from '../db/client.js';
import deleteExpiredSessionsQuery from '../db/queries/sessions/delete_expired_sessions.sql';

/** The `{ session, user }` object better-auth returns for a signed-in request. */
export type Session = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;

/** Variables the middlewares in this file put on the context. */
export type AuthVariables = {
  session: Session | null;
  user: Session['user'] | null;
};

export type AuthEnv = { Variables: AuthVariables };

export type AuthedVariables = {
  session: Session,
  user: Session['user'],
};

export type AuthedEnv = { Variables: AuthedVariables };

/** Minimum gap between two expired-session sweeps — one DELETE a day. */
const SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** When the last sweep ran (epoch ms); 0 = never, so the first request after boot clears the backlog. */
let lastSweepAt = 0;

/**
 * better-auth rejects expired sessions but never deletes them, so rows
 * pile up forever. This piggybacks on traffic instead of adding a cron:
 * at most one DELETE per SWEEP_INTERVAL_MS, and the first request after
 * boot also purges whatever backlog exists — no migration needed.
 */
const sweepExpiredSessions = async () => {
  lastSweepAt = Date.now();
  await deleteExpiredSessionsQuery.run(db, { now: new Date().toISOString() });
};

/**
 * Resolves the session from the request's cookies once and exposes
 * session/user on the context. Without a cookie better-auth short-circuits
 * before touching the database, so it's cheap on the anonymous path.
 */
export const session: MiddlewareHandler<AuthEnv> = async (c, next) => {
  if (Date.now() - lastSweepAt >= SWEEP_INTERVAL_MS) await sweepExpiredSessions();
  const current = await auth.api.getSession({ headers: c.req.raw.headers });
  c.set('session', current);
  c.set('user', current?.user ?? null);
  await next();
};

/** Guard: signed-in only — otherwise back to the login form. */
export const requireAuth: MiddlewareHandler<AuthEnv> = async (c, next) => {
  if (!c.get('session')) {
    return c.redirect('/login', 303);
  }
  await next();
};

/** Guard: guests only — signed-in users get bounced to the dashboard. */
export const guestOnly: MiddlewareHandler<AuthEnv> = async (c, next) => {
  if (c.get('session')) {
    return c.redirect('/home', 303);
  }
  await next();
};
