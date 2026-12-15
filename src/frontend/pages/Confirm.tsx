import { useBusy } from "../effects/useBusy.js";
import Nav from "../common/Nav.js";

export type ConfirmProps = {
  active: "home" | "feeds" | "profile";
  kind: "read" | "delete";
  /** The entity page: Cancel returns here, the form posts to `${basePath}/${kind}`. */
  basePath: string;
  /** What the read message calls it — "section" or "feed". */
  subject: string;
};

/**
 * The one confirmation page behind all four confirm routes (read/delete
 * × section/subscription): identical skeleton, only the copy, the kind
 * and the danger styling differ.
 */
export default function Confirm({ active, kind, basePath, subject }: ConfirmProps) {
  const [busy, setBusy] = useBusy();

  const heading = kind === "read" ? "Read?" : "Delete?";
  const message =
    kind === "read"
      ? `Are you sure you want to mark this ${subject} as read?`
      : "Are you sure you want to delete this?";
  const confirmLabel = kind === "read" ? "Read all" : "Delete";

  return <>
    <header>
      <Nav active={active} />
    </header>
    <main>
      <section>
        <hgroup>
          <h1>{heading}</h1>
          <p>{message}</p>
        </hgroup>
      </section>

      <form method={'post'} action={`${basePath}/${kind}`} onSubmit={() => setBusy(true)}>
        <div className={'row disable-mobile'}>
          <a href={basePath} role={'button'} type={'reset'} aria-disabled={busy}>
            Cancel
          </a>
          <div></div>
          <button
            className={kind === "delete" ? "error" : undefined}
            type={'submit'}
            disabled={busy}
            aria-busy={busy}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </main>
  </>
}
