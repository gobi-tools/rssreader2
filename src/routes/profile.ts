import { Hono } from "hono";
import r from '../frontend/react-srv.js';
import Profile, { type BillingView } from "../frontend/pages/Profile.js";
import { requireAuth, type AuthedEnv } from '../middleware/session.js';
import { billingRowFor } from "../billing/store.js";
import { refreshSubscription } from "../billing/reconcile.js";
import { billingState } from "../payments/index.js";

/**
 * The subscription notice and the one relevant billing action for
 * Profile, pulled from Creem first when the row may be out of date.
 */
async function billingView(
  user: { id: string; email: string },
  welcome: boolean,
): Promise<BillingView> {
  const row = await refreshSubscription({
    userId: user.id,
    email: user.email,
    row: await billingRowFor(user.id),
    force: welcome,
  });
  const state = billingState(row ?? null);

  return {
    welcome: welcome && state.access !== "paid",
    message: state.message,
    showCheckout: state.showCheckout,
    showPortal: state.showPortal,
  };
}

export const profileRoutes = new Hono<AuthedEnv>()
  .get('/', requireAuth, async (c) =>
    c.html(r.render(Profile, {
      title: "Profile",
      email: c.var.user.email,
      billing: await billingView(
        c.var.user,
        c.req.query("welcome") !== undefined,
      ),
    })),
  );
