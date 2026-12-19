import { useState } from "preact/hooks";
import { PlusIcon } from "../common/Icons.js";
import Nav from "../common/Nav.js";
import BillingBanner from "../common/BillingBanner.js";
import type { Banner } from "../../payments/access.js";
import { filterBySearchTerm } from "../utils/utils.js";
import SearchBar from "../common/SearchBar.js";

type SectionProp = {
  id: string;
  name: string;
  unread: number;
};

type DashboardProps = {
  sections: SectionProp[];
  banner?: Banner;
};

export default function Home({ sections, banner }: DashboardProps) {
  // Derived, not stored: the search term recomputes the list directly
  // (a filtered snapshot in state went stale whenever `sections` changed).
  const [searchTerm, setSearchTerm] = useState('');
  const displayed = sections.filter((s) => filterBySearchTerm(searchTerm, s.name));

  return <>
    <BillingBanner banner={banner} />
    <header>
      <Nav active={'home'} />
    </header>
    <main>
      <section>
        <div role={'group'}>
          <div className={'row'}>
            <div className={'header'}>
              <hgroup>
                <h1>Home</h1>
                <span>{sections.length} Newsletters</span>
              </hgroup>
            </div>
            <a href="/sections/new">
              <button class={'success button-small'}>
                <PlusIcon />
              </button>
            </a>
          </div>
        </div>
        <SearchBar onSearchChanged={setSearchTerm} />
      </section>

      <ul className={'main-list'}>
        {displayed.map((s) => (
          <li key={s.id}>
            <a href={`/sections/${s.id}`}>{s.name} {s.unread > 0 && <span className={'success'}>({s.unread} new)</span>}</a>
          </li>
        ))}
      </ul>
    </main>
  </>;
}
