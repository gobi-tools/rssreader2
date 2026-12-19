import { useBusy } from "../effects/useBusy.js";
import Nav from "../common/Nav.js";
import BillingBanner from "../common/BillingBanner.js";
import type { Banner } from "../../payments/access.js";

export type AddFeedProps = {
  url?: string;
  formError?: string;
  banner?: Banner;
};

export default function AddFeed({ url, formError, banner }: AddFeedProps) {
  const [busy, setBusy] = useBusy();

  return <>
    <BillingBanner banner={banner} />
    <header>
      <Nav active={'feeds'} />
    </header>
    <main>
      <section>
        <hgroup>
          <h1>New feed</h1>
          <p>Add details</p>
        </hgroup>
      </section>

      {formError && <p className="error">{formError}</p>}
      <form method="post" action="/feeds" onSubmit={() => setBusy(true)}>
        <label>
          Feed URL
          <input
            type={'url'}
            name={'url'}
            defaultValue={url}
            required
            readOnly={busy}
            placeholder={'https://example.com/feed'}
          />
        </label>
        <button type={'submit'} disabled={busy} aria-busy={busy}>
          <span>Add</span>
        </button>
      </form>
    </main>
  </>
}