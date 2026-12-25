// K1, pages of the shared catalogue of places (design part 39, section 9.2; TLFCS09): one reader
// serves every tenant and keeps files in memory, so what tenant A asks must change nothing of what
// tenant B is answered, and no answer, error or cursor may hold the salt of either.
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { type CatalogueReader, createCatalogueReader } from '../../src/finder/catalogue/index';
import {
  area,
  type Invented,
  inventedCatalogue,
  memoryStore,
  readerOptions,
  type Search,
} from '../finder/catalogue/support';

let invented: Invented;
beforeAll(() => {
  invented = inventedCatalogue();
});

const reader = () => {
  const store = memoryStore(invented.files);
  return {
    store,
    reader: createCatalogueReader(readerOptions(store, invented.release)),
  };
};

interface Tenant {
  salt: string;
  search: Search;
}

/** Everything a tenant is told: each page, and how its wrong calls end. */
type Told = unknown[];

/** The calls of one tenant, one at a time, so that another's can go between them. */
async function* calls(of: CatalogueReader, { salt, search }: Tenant): AsyncGenerator<unknown> {
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<CatalogueReader['page']>> = await of.page(search, salt, cursor);
    cursor = page.next;
    yield page;
  } while (cursor !== null);
  yield await of.count(search);
}

async function told(of: CatalogueReader, tenant: Tenant): Promise<Told> {
  const all: Told = [];
  for await (const answer of calls(of, tenant)) all.push(answer);
  return all;
}

/** Both in turns, `first` before `second`. */
async function inTurns(of: CatalogueReader, first: Tenant, second: Tenant): Promise<[Told, Told]> {
  const walks = [calls(of, first), calls(of, second)];
  const all: [Told, Told] = [[], []];
  let open = true;
  while (open) {
    open = false;
    for (const [at, walk] of walks.entries()) {
      const { done, value } = await walk.next();
      if (done) continue;
      all[at as 0 | 1].push(value);
      open = true;
    }
  }
  return all;
}

const tenants = (): [Tenant, Tenant] => [
  { salt: newId(), search: { categories: [], places: [area('SE'), area('NO')] } },
  { salt: newId(), search: { categories: [], places: [area('SE'), area('GB')] } },
];

describe('two tenants and one reader', () => {
  const answeredAlike = async ([a, b]: [Tenant, Tenant]) => {
    const alone = [await told(reader().reader, a), await told(reader().reader, b)] as const;
    expect(alone[0].length).toBeGreaterThan(2);
    expect(alone[0]).not.toEqual(alone[1]);
    const shared = reader().reader;
    expect(await told(shared, a)).toEqual(alone[0]);
    expect(await told(shared, b)).toEqual(alone[1]);
    expect(await told(shared, a)).toEqual(alone[0]);
    expect(await inTurns(reader().reader, a, b)).toEqual([alone[0], alone[1]]);
    expect(await inTurns(reader().reader, b, a)).toEqual([alone[1], alone[0]]);
    const together = reader().reader;
    expect(await Promise.all([told(together, a), told(together, b)])).toEqual([...alone]);
  };

  it('are answered the same with and without the calls of the other, in either order', () =>
    answeredAlike(tenants()));

  it('also when both search for the same: only the salt tells them apart', async () => {
    const [a, b] = tenants();
    await answeredAlike([a, { ...b, search: a.search }]);
    const { reader: shared } = reader();
    // Each has an order of its own, also when the other asked just before.
    const first = (await shared.page(a.search, a.salt, null)).places.map(({ id }) => id);
    const second = (await shared.page(a.search, b.salt, null)).places.map(({ id }) => id);
    expect(second).not.toEqual(first);
    // And the walk of one is not the other's to go on with.
    const { next } = await shared.page(a.search, a.salt, null);
    expect(next).not.toBeNull();
    await expect(shared.page(a.search, b.salt, next)).rejects.toMatchObject({
      code: 'cursor_invalid',
    });
  });

  it('neither answer, error, cursor nor key that is read holds a salt', async () => {
    const [a, b] = tenants();
    const { store, reader: shared } = reader();
    const answers = await inTurns(shared, a, b);
    const cursors = answers
      .flat()
      .flatMap((answer) => (answer as { next?: string | null }).next ?? []);
    expect(cursors.length).toBeGreaterThan(1);
    const errors: unknown[] = [];
    for (const [own, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const theirs = (await shared.page(other.search, other.salt, null)).next;
      for (const call of [
        // The other's cursor, with the own search and with the other's.
        () => shared.page(own.search, own.salt, theirs),
        () => shared.page(other.search, own.salt, theirs),
        () => shared.page(own.search, `${own.salt}${'x'.repeat(200)}`, null),
      ])
        errors.push(await call().catch((e: Error) => e));
    }
    const refused = ['cursor_invalid', 'cursor_invalid', 'search_invalid'];
    expect(errors.map((e) => (e as { code?: string }).code)).toEqual([...refused, ...refused]);
    const seen = [
      JSON.stringify(answers),
      ...cursors.map((cursor) => Buffer.from(cursor, 'base64url').toString()),
      ...errors.map((e) => `${(e as Error).stack} ${JSON.stringify(e)}`),
      ...store.asked,
    ].join('\n');
    for (const { salt } of [a, b]) {
      expect(seen).not.toContain(salt);
      expect(seen).not.toContain(Buffer.from(salt).toString('base64url'));
    }
  });
});
