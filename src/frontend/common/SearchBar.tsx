import { useState } from "preact/hooks";

export type SearchProps = {
  onSearchChanged: (e: string) => void
}

export default function SearchBar({ onSearchChanged }: SearchProps) {
  const [searchTerm, setSearchTerm] = useState('');

  const onUpdateSearch = (e: any) => {
    const rawTerm = e.target.value;
    setSearchTerm(rawTerm);
    onSearchChanged(rawTerm);
  }

  return <div className={'hide-on-desktop'}>
    <input id='search-bar' type={'search'} placeholder={'Search...'} value={searchTerm} onChange={(e) => onUpdateSearch(e)} />
  </div>
}