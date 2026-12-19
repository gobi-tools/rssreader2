import { useState } from "preact/hooks";
import Nav from "../common/Nav.js";
import BillingBanner from "../common/BillingBanner.js";
import type { Banner } from "../../payments/access.js";
import { filterBySearchTerm, getHostname, groupByDate } from "../utils/utils.js";
import { OKIcon, TrashIcon } from "../common/Icons.js";
import SearchBar from "../common/SearchBar.js";
import ItemGroups from "../common/ItemGroups.js";

export type ItemProp = {
  id: string;
  title: string | null;
  url: string;
  date: string;
  read: boolean;
};

export type FeedProp = {
  title: string;
  url: string;
  siteUrl: string | null;
  subscriptionId: string;
  lastError: string | null;
};

export type FeedProps = {
  feed: FeedProp,
  items: ItemProp[],
  banner?: Banner;
};

export default function Feed({ feed, items, banner }: FeedProps) {
  const [opened, setOpened] = useState<string[]>([]);
  const open = (id: string) => setOpened((ids) => [...ids, id]);

  const [searchTerm, setSearchTerm] = useState('');
  const displayed = items.filter((s) => filterBySearchTerm(searchTerm, s.title ?? s.url));
  const grouped = groupByDate(displayed);

  return <>
    <BillingBanner banner={banner} />
    <header>
      <Nav active={'feeds'} />
    </header>
    <main>
      <section>
        <div role={'group'}>
          <div className={'row gap-small'}>
            <div className={'header'}>
              <hgroup>
                <h1>{feed.title}</h1>
                <a className={'word-break'} href={feed.siteUrl ?? feed.url} target={'_blank'}>{getHostname(feed.url)}</a>
              </hgroup>
              {feed.lastError && (
                <p className={'error'}>Last fetch failed: {feed.lastError}</p>
              )}
            </div>
            <a role={'button'} className={'button-small'} href={`/feeds/subscription/${feed.subscriptionId}/read`}>
              <OKIcon />
            </a>
            <a role={'button'} className={'error button-small'} href={`/feeds/subscription/${feed.subscriptionId}/delete`}>
              <TrashIcon />
            </a>
          </div>
        </div>
        <SearchBar onSearchChanged={setSearchTerm} />
      </section>

      {displayed.length === 0 && <p>Nothing here yet.</p>}
      <ItemGroups groups={grouped} opened={opened} onOpen={open} />
    </main>
  </>
}