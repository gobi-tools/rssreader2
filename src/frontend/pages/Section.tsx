import { useMemo, useState } from 'preact/hooks';
import Nav from "../common/Nav.js";
import { filterRead, groupByDate } from '../utills/utils.js';
import { EditIcon, OKIcon, RefreshIcon, UnreadIcon } from '../common/Icons.js';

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
  index: number;
};

export type SectionProps = {
  section: SectionProp;
  items: ItemProp[];
}

export type DetailedItem = {
  id: string;
  title: string | null;
  url: string;
  date: string;
  feedTitle: string | null;
  read: boolean;
  day: string;
  year: number;
};

export default function Section({ section, items }: SectionProps) {
  const [opened, setOpened] = useState<string[]>([]);
  const open = (id: string) => setOpened((ids) => [...ids, id]);

  const unread = useMemo<number>(() => {
    return items.filter((i) => !(i.read || opened.includes(i.id))).length;
  }, [items, opened]);

  const [showUnread, setShowUnread] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const grouped = groupByDate(items);
  const filtered = filterRead(grouped, showUnread);

  return <>
    <header>
      <Nav active={'home'} />
    </header>
    <main>
      <section role={'group'}>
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
              <RefreshIcon/>
            </button>
          </form>
          <button
            onClick={() => setShowUnread(!showUnread)}
            className={`button-small ${showUnread && 'success'}`}>
            <UnreadIcon />
          </button>
          <a href={`/sections/${section.id}/read`} role={'button'} className={'button-small'}>
            <OKIcon />
          </a>
          <a href={`/sections/${section.id}/edit`} role={'button'} className={'button-small'}>
            <EditIcon />
          </a>
        </div>
      </section>

      {filtered.length === 0 && <p>Nothing here yet.</p>}
      {filtered.map((group) => (
        <section key={group.label}>
          <h2>{group.label}</h2>

          <ul className={'main-list'}>
            {group.items.map((i) => {
              const title = i.title ?? i.url;
              const read = i.read || opened.includes(i.id);

              return (
                <li key={i.id} className={'row disable-mobile padding-bottom'}>
                  <div className={'col-3 text-light ellipsis'}>
                    {i.feedTitle}
                  </div>
                  <div>
                    <a
                      href={`/items/${i.id}/open`}
                      target={'_blank'}
                      rel={'noopener'}
                      onClick={() => open(i.id)}
                      onAuxClick={() => open(i.id)}>
                      {read && <span className={'read'}>{title}</span>}
                      {!read && <span>{title}</span>}
                    </a>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </main>
  </>
}