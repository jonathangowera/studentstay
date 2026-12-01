import "server-only";

import { unstable_rethrow } from "next/navigation";
import { reportError, type FriendlyError } from "@/lib/errors";
import type { ListingFilters } from "@/lib/listings/filters";
import { institutions, searchListings, type Institution, type SearchResult } from "./listings";
import { getViewer, type Viewer } from "./viewer";

export type ListingsPageLoaders = {
  institutions: () => Promise<Institution[]>;
  getViewer: () => Promise<Viewer>;
  searchListings: (f: ListingFilters) => Promise<SearchResult>;
};

const LOADERS: ListingsPageLoaders = { institutions, getViewer, searchListings };

export type ListingsPageData = {
  /** The filters the page uses: the parsed filters, with an unknown institution code dropped. */
  f: ListingFilters;
  insts: Institution[];
  viewer: Viewer;
  result: SearchResult;
  loadError: FriendlyError | null;
};

const NO_RESULT: SearchResult = { rows: [], total: 0, ms: 0 };

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };
const settle = <T>(p: Promise<T>): Promise<Settled<T>> =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

/**
 * Everything /listings reads before it renders.
 *
 * - With an institution code in the address, the code is checked against the institutions list first and an unknown
 *   code is dropped, so the search waits for that list. checkAddress runs before the viewer and the search are read.
 * - Without a code, nothing depends on the list, so the institutions, the viewer and the search load together. That
 *   saves one Supabase round trip on the usual search. checkAddress runs once they are in.
 *
 * Both paths give the same result: when the institutions cannot be read the search is not used (loadError says
 * why), and a failed search is reported only when it is used. checkAddress may throw Next's redirect.
 */
export async function loadListingsPage(
  parsed: ListingFilters,
  checkAddress: (f: ListingFilters, loadError: FriendlyError | null) => void,
  loaders: ListingsPageLoaders = LOADERS,
): Promise<ListingsPageData> {
  if (!parsed.institution) {
    const [instsRes, viewer, searchRes] = await Promise.all([
      settle(loaders.institutions()),
      loaders.getViewer(),
      settle(loaders.searchListings(parsed)),
    ]);
    if (!instsRes.ok) {
      unstable_rethrow(instsRes.error);
      const loadError = reportError("load institutions", instsRes.error);
      checkAddress(parsed, loadError);
      return { f: parsed, insts: [], viewer, result: NO_RESULT, loadError };
    }
    checkAddress(parsed, null);
    if (!searchRes.ok) {
      unstable_rethrow(searchRes.error);
      return { f: parsed, insts: instsRes.value, viewer, result: NO_RESULT, loadError: reportError("search listings", searchRes.error) };
    }
    return { f: parsed, insts: instsRes.value, viewer, result: searchRes.value, loadError: null };
  }

  let insts: Institution[] = [];
  let loadError: FriendlyError | null = null;
  try {
    insts = await loaders.institutions();
  } catch (err) {
    unstable_rethrow(err);
    loadError = reportError("load institutions", err);
  }

  // Unknown institution codes are dropped, so the page never filters on something the visitor cannot see.
  const f: ListingFilters =
    insts.length && !insts.some((i) => i.code === parsed.institution) ? { ...parsed, institution: null } : parsed;
  checkAddress(f, loadError);

  const viewer = await loaders.getViewer();
  let result = NO_RESULT;
  if (!loadError) {
    try {
      result = await loaders.searchListings(f);
    } catch (err) {
      unstable_rethrow(err);
      loadError = reportError("search listings", err);
    }
  }
  return { f, insts, viewer, result, loadError };
}
