import { SearchWorkspace, type SearchProps } from './SearchWorkspace';

export function SearchPanel(props: SearchProps) {
  return <aside className="app-sidebar">
    <div className="side-head">搜索</div>
    <SearchWorkspace {...props} />
  </aside>;
}
