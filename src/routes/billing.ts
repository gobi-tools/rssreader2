import { Hono } from "hono";
import { requireAuth, type AuthedEnv } from "../middleware/session.js";
import { billingRowFor } from "../billing/store.js";
import { billingState, createCheckout, createPortalLink } from "../payments/index.js";

/**
 * Billing actions: the two POSTs that hand the user off to Creem
 * (hosted checkout / customer portal). The status UI lives on Profile.
 */
export const billingRoutes = new Hono<AuthedEnv>()
  .post("/billing/checkout", requireAuth, async (c) => {
    const row = await billingRowFor(c.var.user.id);
    if (!billingState(row ?? null).showCheckout) {
      return c.redirect("/profile", 303);
    }
    try {
      const checkout = await createCheckout({
        userId: c.var.user.id,
        email: c.var.user.email,
        successUrl: `${new URL(c.req.url).origin}/profile?welcome=1`,
      });
      return c.redirect(checkout.checkout_url, 303);
    } catch (err) {
      return c.text(
        `Could not start checkout: ${err instanceof Error ? err.message : String(err)}`,
        502,
      );
    }
  })
  .post("/billing/portal", requireAuth, async (c) => {
    const row = await billingRowFor(c.var.user.id);
    if (!row?.creemCustomerId) return c.text("No billing account yet", 404);
    try {
      const portal = await createPortalLink(
        row.creemCustomerId,
        row.creemSubscriptionId ?? undefined,
      );
      return c.redirect(portal.customer_portal_link, 303);
    } catch (err) {
      return c.text(
        `Could not open billing portal: ${err instanceof Error ? err.message : String(err)}`,
        502,
      );
    }
  });
