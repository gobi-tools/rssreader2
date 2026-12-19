import assert from "node:assert/strict";
import test, { describe } from "node:test";

import {
  billingBanner,
  billingState,
  isSubscriptionGranting,
  type BillingStatus,
} from "./access.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-15T12:00:00.000Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * DAY);
const daysAhead = (d: number) => new Date(NOW.getTime() + d * DAY);

const state = (status: BillingStatus, currentPeriodEnd: Date | null) => ({
  status,
  currentPeriodEnd,
});

describe("isSubscriptionGranting", () => {
  test("a running trial grants access; an ended trial does not", () => {
    assert.equal(isSubscriptionGranting(state("trial", daysAhead(1)), NOW), true);
    assert.equal(isSubscriptionGranting(state("trial", daysAgo(1)), NOW), false);
    assert.equal(isSubscriptionGranting(state("trial", null), NOW), false);
  });

  test("granting Creem statuses grant while their period is running", () => {
    for (const status of [
      "active",
      "trialing",
      "past_due",
      "scheduled_cancel",
      "canceled",
    ] as const) {
      assert.equal(
        isSubscriptionGranting(state(status, daysAhead(1)), NOW),
        true,
        status,
      );
      assert.equal(
        isSubscriptionGranting(state(status, daysAgo(1)), NOW),
        false,
        `${status} after period end`,
      );
      assert.equal(
        isSubscriptionGranting(state(status, null), NOW),
        false,
        `${status} without period end`,
      );
    }
  });

  test("non-granting statuses never grant, even with a future period end", () => {
    for (const status of [
      "expired",
      "paused",
      "unpaid",
      "incomplete",
      "error",
    ] as const) {
      assert.equal(
        isSubscriptionGranting(state(status, daysAhead(20)), NOW),
        false,
        status,
      );
    }
  });

  test("a canceled subscription keeps the period the customer paid for", () => {
    // Creem does not automatically refund that period, so the date in
    // the row is the customer's access entitlement.
    assert.equal(
      isSubscriptionGranting(state("canceled", daysAhead(20)), NOW),
      true,
    );
    assert.equal(isSubscriptionGranting(state("canceled", daysAgo(1)), NOW), false);
  });

  test("no row means no access", () => {
    assert.equal(isSubscriptionGranting(null, NOW), false);
  });
});

describe("billingState", () => {
  test("a running trial grants access, shows checkout and no portal", () => {
    const s = billingState(state("trial", daysAhead(14)), NOW);
    assert.equal(s.access, "trial");
    assert.equal(s.showCheckout, true);
    assert.equal(s.showPortal, false);
    assert.match(s.message, /free trial/);
  });

  test("a live paid subscription manages billing and hides checkout", () => {
    const s = billingState(
      { ...state("active", daysAhead(20)), creemCustomerId: "cust_1" },
      NOW,
    );
    assert.equal(s.access, "paid");
    assert.equal(s.showCheckout, false);
    assert.equal(s.showPortal, true);
    assert.equal(s.message, "Thanks for subscribing.");
  });

  test("canceled paid-through access keeps the portal and hides checkout", () => {
    const s = billingState(
      { ...state("canceled", daysAhead(5)), creemCustomerId: "cust_1" },
      NOW,
    );
    assert.equal(s.access, "paidThrough");
    assert.equal(s.showCheckout, false);
    assert.equal(s.showPortal, true);
    assert.match(s.message, /access until 2026-12-20/);
  });

  test("a lapsed canceled row offers checkout only", () => {
    const s = billingState(
      {
        ...state("canceled", daysAgo(1)),
        creemCustomerId: "cust_1",
      },
      NOW,
    );
    assert.equal(s.access, "none");
    assert.equal(s.showCheckout, true);
    assert.equal(s.showPortal, false);
    assert.match(s.message, /no longer active/);
  });

  test("past_due after the period still points at Manage billing", () => {
    const s = billingState(
      {
        ...state("past_due", daysAgo(1)),
        creemCustomerId: "cust_1",
      },
      NOW,
    );
    assert.equal(s.access, "none");
    assert.equal(s.showCheckout, true);
    assert.equal(s.showPortal, true);
    assert.match(s.message, /payment didn't go through/);
  });
});

describe("billingBanner", () => {
  test("a running trial counts down its whole duration", () => {
    assert.deepEqual(billingBanner(state("trial", daysAhead(14)), NOW), {
      kind: "trial",
      daysLeft: 14,
    });
    assert.deepEqual(billingBanner(state("trial", daysAhead(2)), NOW), {
      kind: "trial",
      daysLeft: 2,
    });
  });

  test("an ended trial has no banner", () => {
    assert.equal(billingBanner(state("trial", daysAgo(1)), NOW), undefined);
    assert.equal(billingBanner(state("trial", null), NOW), undefined);
  });

  test("scheduled_cancel announces the ending date until the period ends", () => {
    assert.deepEqual(
      billingBanner(state("scheduled_cancel", daysAhead(5)), NOW),
      { kind: "ending", daysLeft: 5, endsOn: "2026-12-20" },
    );
    assert.equal(
      billingBanner(state("scheduled_cancel", daysAgo(1)), NOW),
      undefined,
    );
  });

  test("canceled with paid-through access shows the Manage billing banner", () => {
    assert.deepEqual(billingBanner(state("canceled", daysAhead(5)), NOW), {
      kind: "canceled",
      endsOn: "2026-12-20",
    });
    assert.equal(billingBanner(state("canceled", daysAgo(1)), NOW), undefined);
    assert.equal(billingBanner(state("canceled", null), NOW), undefined);
  });

  test("past_due asks for a card update while the period still runs", () => {
    assert.deepEqual(billingBanner(state("past_due", daysAhead(5)), NOW), {
      kind: "payment",
    });
    assert.equal(billingBanner(state("past_due", daysAgo(1)), NOW), undefined);
  });

  test("running and already-ended subscriptions have no banner", () => {
    assert.equal(billingBanner(state("active", daysAhead(20)), NOW), undefined);
    assert.equal(billingBanner(state("trialing", daysAhead(20)), NOW), undefined);
    assert.equal(billingBanner(state("expired", daysAgo(1)), NOW), undefined);
    assert.equal(billingBanner(null, NOW), undefined);
  });
});
