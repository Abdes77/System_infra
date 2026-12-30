// Finding pages about a business by its name (Q45.1111). No provider is chosen (open point C45-5),
// so there is no search and `publicSearch()` is null: the pages come from the business's website
// and from the workspace itself. A provider's adapter goes here, through the gate for outgoing calls
// (./egress.ts), with an answer within a few seconds: the end of a website's reading waits for it.

export interface PublicSearch {
  /** The addresses of pages about a business, best first. They are proposals: nothing asks for them. */
  find(q: { name: string; city: string | null; country: string | null }): Promise<string[]>;
}

let override: PublicSearch | null = null;

/** The search of this process; null: there is none. */
export function publicSearch(): PublicSearch | null {
  return override;
}

/** Test seam (like `setEgressForTests`); `null` removes it. Refused unless APP_ENV is `test`. */
export function setPublicSearchForTests(search: PublicSearch | null): void {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'test') {
    throw new Error('setPublicSearchForTests: only with APP_ENV=test');
  }
  override = search;
}
