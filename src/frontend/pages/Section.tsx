import { useMemo, useState } from 'preact/hooks';
import Nav from "../common/Nav.js";
import BillingBanner from "../common/BillingBanner.js";
import type { Banner } from "../../payments/access.js";
import { filterGroupsBySearch, filterRead, groupByDate } from '../utils/utils.js';
import { EditIcon, OKIcon, RefreshIcon, UnreadIcon } from '../common/Icons.js';
import SearchBar from '../common/SearchBar.js';
import ItemGroups from '../common/ItemGroups.js';

export type SectionProp = {
  id: string;
  name: string;
};

export type ItemProp = {
  id: string;
  title: string | null;
  url: string;
  date: string;
  feedTitle: string | null;
  read: boolean;
};

export type SectionProps = {
  section: SectionProp;
  items: ItemProp[];
  banner?: Banner;
}

export default function Section({ section, items, banner }: SectionProps) {
  const [opened, setOpened] = useState<string[]>([]);
  const open = (id: string) => setOpened((ids) => [...ids, id]);

  const unread = useMemo<number>(() => {
    return items.filter((i) => !(i.read || opened.includes(i.id))).length;
  }, [items, opened]);

  const [showUnread, setShowUnread] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const grouped = groupByDate(items);
  const filtered = filterRead(grouped, showUnread);
  // Derived, not stored: both the unread toggle and the search term must
  // recompute the list (a snapshot in state went stale on either change).
  const [searchTerm, setSearchTerm] = useState('');
  const displayed = filterGroupsBySearch(filtered, searchTerm);

  return <>
    <BillingBanner banner={banner} />
    <header>
      <Nav active={'home'} />
    </header>
    <main>
      <section>
        <div role={'group'}>
          <div className={'row gap-small'}>
            <div className={'header'}>
              <hgroup>
                <h1>{section.name}</h1>
                <p>{items.length} articles {unread > 0 && <span className={'success'}>({unread} new)</span>}</p>
              </hgroup>
            </div>
            <form
              className={'margin-bottom-zero'}
              method={'post'}
              action={`/sections/${section.id}/refresh`}
              onSubmit={() => setRefreshing(true)}>
              <button
                className={'button-small'}
                disabled={refreshing}
                aria-busy={refreshing}>
                <RefreshIcon />
              </button>
            </form>
            <button
              onClick={() => setShowUnread(!showUnread)}
              className={showUnread ? 'button-small success' : 'button-small'}>
              <UnreadIcon />
            </button>
            <a href={`/sections/${section.id}/read`} role={'button'} className={'button-small'}>
              <OKIcon />
            </a>
            <a href={`/sections/${section.id}/edit`} role={'button'} className={'button-small'}>
              <EditIcon />
            </a>
          </div>
        </div>
        <SearchBar onSearchChanged={setSearchTerm} />
      </section>

      {displayed.length === 0 && <p>Nothing here yet.</p>}
      <ItemGroups groups={displayed} opened={opened} onOpen={open} showFeedTitle />
    </main>
  </>
}