import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { BillingStatus } from "../payments/index.js";
import { user } from "./auth-schema.js";

/**
 * One row per user, created with the account as status "trial" (14-day
 * period end, no Creem ids). Creem webhooks and reconciliation then fill
 * in the Creem ids and overwrite status/period end with Creem's verbatim
 * values. Access and banners read only this row.
 *
 * Named `billing_subscription` because `subscription` is already the
 * feed-subscription table in this app.
 */
export const billingSubscription = sqliteTable("billing_subscription", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
  creemCustomerId: text("creem_customer_id"),
  creemSubscriptionId: text("creem_subscription_id").unique(),
  status: text("status").$type<BillingStatus>().notNull(),
  currentPeriodEnd: integer("current_period_end", { mode: "timestamp_ms" }),
  /** Last time we asked Creem for this row's state (success or failure). */
  lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});
