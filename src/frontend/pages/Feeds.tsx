import { useState } from "preact/hooks";
import { PlusIcon } from "../common/Icons.js";
import Nav from "../common/Nav.js";
import { filterBySearchTerm, getHostname } from "../utills/utils.js";
import SearchBar from "../common/SearchBar.js";

export type FeedItemProp = {
  id: String;
  title: string | null;
  url: string;
  siteUrl: string | null;
  lastError: string | null;
  isOrphan: boolean;
  subscriptionId: string;
};

export type FeedsProps = {
  feeds: FeedItemProp[]
};

export default function Feeds({ feeds }: FeedsProps) {
  const [displayed, setDisplayed] = useState(feeds);

  const onSearchChanged = (term: string) => {
    const filtered = feeds.filter((s) => filterBySearchTerm(term, s.title ?? s.url));
    setDisplayed(filtered);
  }

  return <>
    <header>
      <Nav active={'feeds'} />
    </header>
    <main>
      <section>
        <div role={'group'}>
          <div className={"row"}>
            <div class={'header'}>
              <hgroup>
                <h1>Feeds</h1>
                <span>{displayed.length} Feeds</span>
              </hgroup>
            </div>
            <a href="/feeds/new">
              <button className={'success button-small'}>
                <PlusIcon />
              </button>
            </a>
          </div>
        </div>
        <SearchBar onSearchChanged={onSearchChanged} />
      </section>

      <ul className={'main-list'}>
        {displayed.map((f) => (
          <li key={f.subscriptionId} className={'row'}>
            <p>
              <a
                className={`${f.isOrphan === true ? 'success' : ''}`}
                href={`/feeds/subscription/${f.subscriptionId}`}>
                {f.title ?? f.url}
              </a>
              <br />
              <span className={'text-light'}>
                <small>{getHostname(f.url)}</small>
              </span>
              {f.lastError && (
                <>
                  <br />
                  <small className={'error'}>Last fetch failed: {f.lastError}</small>
                </>
              )}
            </p>
          </li>
        ))}
      </ul>
    </main>
  </>
}
