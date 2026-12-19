import Nav from "../common/Nav.js";

/** The subscription notice and the one relevant billing action. */
export type BillingView = {
  /** Landed back from checkout and still waiting for the webhook. */
  welcome: boolean;
  message: string;
  showCheckout: boolean;
  showPortal: boolean;
};

type ProfileProps = {
  email: string;
  billing: BillingView;
};

export default function Profile({ email, billing }: ProfileProps) {
  return <>
    <header>
      <Nav active={'profile'}></Nav>
    </header>
    <main>
      <section role={'group'}>
        <div className={'row'}>
          <div class={'header'}>
            <hgroup>
              <h1>Profile</h1>
              <p>Welcome, {email}</p>
            </hgroup>
          </div>
        </div>
      </section>

      <article>
        <h2>Subscription</h2>
        {billing.welcome &&
          <p className={'success'}>
            Thanks — if you just paid, your subscription activates within a
            few seconds (webhook). Refresh this page to see it.
          </p>}
        <p>{billing.message}</p>
        {billing.showCheckout &&
          <form method="post" action="/billing/checkout">
            <button type="submit">Subscribe — €3/month</button>
          </form>}
        {billing.showPortal &&
          <form method="post" action="/billing/portal">
            <button type="submit">Manage billing</button>
          </form>}
      </article>

      <form method="post" action="/logout">
        <div className={'row disable-mobile'}>
          <div></div>
          <button type="submit" class={'error'}>
            <span>Sign out</span>
          </button>
        </div>
      </form>
    </main>
  </>
}
