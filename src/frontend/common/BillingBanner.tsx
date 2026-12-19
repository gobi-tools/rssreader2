import type { Banner } from "../../payments/access.js";

type BillingBannerProps = {
  /** Banner state composed by the route; absent = no banner. */
  banner?: Banner;
};

/**
 * Full-width billing notice at the top of `<main>` (the theme's
 * inverted primary aside): trial countdown, a scheduled or already-made
 * cancellation with paid-through access, or a failed-payment prompt.
 * Subscribed users never see a trial banner.
 */
export default function BillingBanner({ banner }: BillingBannerProps) {
  if (!banner) return null;

  let copy;
  switch (banner.kind) {
    case "trial":
      copy = <><b>Free trial</b> — {banner.daysLeft} {banner.daysLeft === 1 ? "day" : "days"} left. <a href="/profile">Subscribe</a> to keep reading your feeds.</>;
      break;
    case "ending":
      copy = <><b>Subscription ending</b> — {banner.daysLeft} {banner.daysLeft === 1 ? "day" : "days"} left (until {banner.endsOn}). <a href="/profile">Manage billing</a> to resume and keep reading your feeds.</>;
      break;
    case "canceled":
      copy = <><b>Subscription canceled</b> — access until {banner.endsOn}. <a href="/profile">Manage billing</a> to resume and keep reading your feeds.</>;
      break;
    case "payment":
      copy = <><b>Payment failed</b> — <a href="/profile">update your card</a> to keep reading your feeds.</>;
      break;
  }

  return <header>
    <aside className="primary inverted align-center"><div>{copy}</div></aside>
  </header>;
}
