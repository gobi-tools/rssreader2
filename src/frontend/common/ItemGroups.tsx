import type { GroupingResult } from "../utills/utils.js";

export type GroupedItem = {
  id: string;
  title: string | null;
  url: string;
  date: string;
  read: boolean;
  feedTitle?: string | null;
};

type ItemGroupsProps = {
  groups: GroupingResult<GroupedItem>[];
  opened: string[];
  onOpen: (id: string) => void;
  /** The section view's feed-title column; the feed view stays a bare link. */
  showFeedTitle?: boolean;
};

/**
 * The grouped item list both reading views share: date-group sections of
 * open-tracking links that strike themselves read once clicked. The row
 * layout differs only by the section view's feed-title column.
 */
export default function ItemGroups({ groups, opened, onOpen, showFeedTitle }: ItemGroupsProps) {
  return <>
    {groups.map((group) => (
      <section key={group.label}>
        <h2>{group.label}</h2>

        <ul className={'main-list'}>
          {group.items.map((i) => {
            const title = i.title ?? i.url;
            const read = i.read || opened.includes(i.id);
            const link = (
              <a
                href={`/items/${i.id}/open`}
                target={'_blank'}
                rel={'noopener'}
                onClick={() => onOpen(i.id)}
                onAuxClick={() => onOpen(i.id)}>
                {read ? <span className={'read'}>{title}</span> : <span>{title}</span>}
              </a>
            );

            return (
              <li key={i.id} className={'row disable-mobile padding-bottom'}>
                {showFeedTitle && (
                  <div className={'col-3 text-light ellipsis'}>{i.feedTitle}</div>
                )}
                {showFeedTitle ? <div>{link}</div> : link}
              </li>
            );
          })}
        </ul>
      </section>
    ))}
  </>;
}
