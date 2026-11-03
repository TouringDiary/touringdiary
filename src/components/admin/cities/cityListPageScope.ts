import type { GeoSelection } from './GeoCascadingFilters';

export type CityListTab = 'all' | 'published' | 'draft' | 'missing';

/** I soli criteri che riportano la paginazione interna alla prima pagina. */
export type CityListPageScope = {
  listTab: CityListTab;
  searchTerm: string;
  geo: GeoSelection;
};

export function sameCityListPageScope(left: CityListPageScope, right: CityListPageScope): boolean {
  return (
    left.listTab === right.listTab &&
    left.searchTerm === right.searchTerm &&
    left.geo.continent === right.geo.continent &&
    left.geo.nation === right.geo.nation &&
    left.geo.region === right.geo.region &&
    left.geo.zone === right.geo.zone &&
    left.geo.city === right.geo.city
  );
}

/** Scheda, ricerca o filtro geografico nuovi: pagina 1. Altrimenti la pagina resta. */
export function localPageAfterCityListFilterChange(
  currentPage: number,
  previous: CityListPageScope,
  next: CityListPageScope,
): number {
  return sameCityListPageScope(previous, next) ? currentPage : 1;
}
