import { useState } from "preact/hooks";
import { PlusIcon } from "../common/Icons.js";
import Nav from "../common/Nav.js";
import { filterBySearchTerm } from "../utills/utils.js";
import SearchBar from "../common/SearchBar.js";

type SectionProp = {
  id: string;
  name: string;
  unread: number;
};

type DashboardProps = {
  sections: SectionProp[];
};

export default function Home({ sections }: DashboardProps) {
  const [displayed, setDisplayed] = useState(sections);

  const onSearchChanged = (term: string) => {
    const filtered = sections.filter((s) => filterBySearchTerm(term, s.name));
    setDisplayed(filtered);
  }

  return <>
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
        <SearchBar onSearchChanged={onSearchChanged} />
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
