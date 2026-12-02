import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { loadListingsPage, type ListingsPageLoaders } from "./listings-page";
import { EMPTY_FILTERS, type ListingFilters } from "@/lib/listings/filters";
import type { Institution, SearchResult } from "./listings";
import type { Viewer } from "./viewer";

const INSTS: Institution[] = [
  { code: "UNZA", name: "University of Zambia", status: "partnered" },
  { code: "CBU", name: "Copperbelt University", status: "partnered" },
];
const VIEWER = { role: null, heart: "sign-in", studentId: null } as unknown as Viewer;
const RESULT: SearchResult = { rows: [], total: 7, ms: 3 };
const NO_RESULT: SearchResult = { rows: [], total: 0, ms: 0 };

const noCode: ListingFilters = { ...EMPTY_FILTERS, types: ["university_hostel"] };
const withCode = (code: string): ListingFilters => ({ ...EMPTY_FILTERS, institution: code });

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Loaders that record the order of events. */
function loaders(over: Partial<ListingsPageLoaders> = {}) {
  const log: string[] = [];
  const l: ListingsPageLoaders = {
    institutions: vi.fn(async () => {
      log.push("institutions");
      return INSTS;
    }),
    getViewer: vi.fn(async () => {
      log.push("viewer");
      return VIEWER;
    }),
    searchListings: vi.fn(async (f: ListingFilters) => {
      log.push(`search:${f.institution ?? "-"}`);
      return RESULT;
    }),
    ...over,
  };
  const checkAddress = vi.fn((f: ListingFilters) => {
    log.push(`check:${f.institution ?? "-"}`);
  });
  return { l, log, checkAddress };
}

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errorSpy.mockRestore());

describe("loadListingsPage without an institution code", () => {
  it("starts the institutions, the viewer and the search together", async () => {
    const inst = deferred<Institution[]>();
    const { l, checkAddress } = loaders({ institutions: vi.fn(() => inst.promise) });
    const loading = loadListingsPage(noCode, checkAddress, l);
    await Promise.resolve();
    // The list is still loading, but the viewer and the search have already started.
    expect(l.getViewer).toHaveBeenCalledTimes(1);
    expect(l.searchListings).toHaveBeenCalledWith(noCode);
    expect(checkAddress).not.toHaveBeenCalled();
    inst.resolve(INSTS);
    const data = await loading;
    expect(data).toEqual({ f: noCode, insts: INSTS, viewer: VIEWER, result: RESULT, loadError: null });
    expect(checkAddress).toHaveBeenCalledWith(noCode, null);
  });

  it("does not use the search when the institutions cannot be read, as before", async () => {
    const { l, checkAddress } = loaders({ institutions: vi.fn(async () => Promise.reject(new Error("down"))) });
    const data = await loadListingsPage(noCode, checkAddress, l);
    expect(data.result).toEqual(NO_RESULT);
    expect(data.insts).toEqual([]);
    expect(data.loadError?.reference).toMatch(/^REF-/);
    expect(checkAddress).toHaveBeenCalledWith(noCode, data.loadError);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain("load institutions");
  });

  it("reports a failed search and shows no results", async () => {
    const { l, checkAddress } = loaders({ searchListings: vi.fn(async () => Promise.reject(new Error("timeout"))) });
    const data = await loadListingsPage(noCode, checkAddress, l);
    expect(data.result).toEqual(NO_RESULT);
    expect(data.insts).toEqual(INSTS);
    expect(data.loadError?.reference).toMatch(/^REF-/);
    expect(String(errorSpy.mock.calls[0][0])).toContain("search listings");
  });

  it("passes on a redirect from checkAddress", async () => {
    const { l } = loaders();
    const redirect = new Error("NEXT_REDIRECT");
    await expect(loadListingsPage(noCode, () => { throw redirect; }, l)).rejects.toBe(redirect);
  });
});

describe("loadListingsPage with an institution code", () => {
  it("checks the code against the institutions before the viewer and the search", async () => {
    const { l, log, checkAddress } = loaders();
    const data = await loadListingsPage(withCode("UNZA"), checkAddress, l);
    expect(log).toEqual(["institutions", "check:UNZA", "viewer", "search:UNZA"]);
    expect(data).toEqual({ f: withCode("UNZA"), insts: INSTS, viewer: VIEWER, result: RESULT, loadError: null });
  });

  it("waits for the institutions before it searches", async () => {
    const inst = deferred<Institution[]>();
    const { l, checkAddress } = loaders({ institutions: vi.fn(() => inst.promise) });
    const loading = loadListingsPage(withCode("UNZA"), checkAddress, l);
    await Promise.resolve();
    expect(l.getViewer).not.toHaveBeenCalled();
    expect(l.searchListings).not.toHaveBeenCalled();
    inst.resolve(INSTS);
    await loading;
    expect(l.searchListings).toHaveBeenCalledTimes(1);
  });

  it("drops an unknown code before it checks the address and searches", async () => {
    const { l, log, checkAddress } = loaders();
    const data = await loadListingsPage(withCode("NOPE"), checkAddress, l);
    expect(data.f.institution).toBeNull();
    expect(log).toEqual(["institutions", "check:-", "viewer", "search:-"]);
  });

  it("keeps the code and skips the search when the institutions cannot be read", async () => {
    const { l, checkAddress } = loaders({ institutions: vi.fn(async () => Promise.reject(new Error("down"))) });
    const data = await loadListingsPage(withCode("NOPE"), checkAddress, l);
    expect(data.f.institution).toBe("NOPE");
    expect(data.result).toEqual(NO_RESULT);
    expect(data.loadError?.reference).toMatch(/^REF-/);
    expect(l.searchListings).not.toHaveBeenCalled();
    expect(l.getViewer).toHaveBeenCalledTimes(1);
  });

  it("reads nothing more after a redirect from checkAddress", async () => {
    const { l } = loaders();
    const redirect = new Error("NEXT_REDIRECT");
    await expect(loadListingsPage(withCode("NOPE"), () => { throw redirect; }, l)).rejects.toBe(redirect);
    expect(l.getViewer).not.toHaveBeenCalled();
    expect(l.searchListings).not.toHaveBeenCalled();
  });
});
