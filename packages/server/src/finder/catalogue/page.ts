// Pages of places (docs/design/part-39.md 9.2, autobuild/SPEC.md Q39.206). The squares of a search
// are walked in the order of a hash of salt and square, so that two tenants do not start with the
// same businesses. Nothing is kept between calls: the cursor says where the walk stands. The salt
// is only ever hashed here; it is not stored, logged, named in an error or put into the cursor.
import { createHash } from 'node:crypto';
import { type Area, areaOf } from './area.ts';
import { withChildren } from './categories.ts';
import { CatalogueError, type CatalogueFiles, type ReleaseInUse, squareFile } from './files.ts';
import { type CataloguePlace, compareText, type FinderPlace, type IndexFile } from './format.ts';

/** Places of one page. */
export const MAX_PAGE_PLACES = 500;
/** A call that has asked for this many files, index and parts counted, reads no further square. */
export const MAX_PAGE_FILES = 8;
const MAX_CURSOR = 1_000;
const MAX_SALT = 200;

export interface PageSearch {
  categories: string[];
  places: FinderPlace[];
}

export interface Page {
  places: CataloguePlace[];
  next: string | null;
}

/**
 * Where a walk stands: in `square` (`<country>/<name>`), behind the place whose id has the hash
 * `after` ('' = at its front). The hash and not the id: an id can have 200 characters of 4 bytes,
 * and a cursor has at most 1,000 characters.
 */
interface Position {
  release: string;
  square: string;
  after: string;
}

interface Square {
  /** `<country>/<name>`: two countries can have a square of one name. */
  id: string;
  name: string;
  hash: string;
  index: IndexFile;
  position: number;
  /** The areas of the search that have this square. */
  areas: Area[];
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const short = (text: string): string => sha256(text).slice(0, 16);

/** Stands for search and salt in a cursor. */
const searchHash = ({ categories, places }: PageSearch, salt: string): string =>
  short(
    JSON.stringify([
      salt,
      categories,
      places.map((p) => [p.country, p.region, p.city, p.postalPrefix, p.radiusKm]),
    ]),
  );

function encode(search: string, { release, square, after }: Position): string {
  const members = { v: 1, release, search, square, after };
  const sum = short(JSON.stringify(members));
  return Buffer.from(JSON.stringify({ ...members, sum })).toString('base64url');
}

const invalid = (): CatalogueError =>
  new CatalogueError('cursor_invalid', 'not a cursor of this search');

/** Only the very text `encode` gives for this search is taken. */
function decode(cursor: string, search: string): Position {
  if (typeof cursor !== 'string' || cursor.length > MAX_CURSOR) throw invalid();
  let members: { [member in keyof Position]?: unknown } | null;
  try {
    members = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as typeof members;
  } catch {
    throw invalid();
  }
  const { release, square, after } = members ?? {};
  if (typeof release !== 'string' || typeof square !== 'string' || typeof after !== 'string')
    throw invalid();
  // Written again it is the same text: the sum is right, the search is this one and there is no
  // other member, spelling or padding.
  const position = { release, square, after };
  if (encode(search, position) !== cursor) throw invalid();
  return position;
}

/** The squares of all areas, each once, in the order of this salt. */
async function squaresOf(
  files: CatalogueFiles,
  inUse: ReleaseInUse,
  { places }: PageSearch,
  categories: ReadonlySet<string> | null,
  salt: string,
  asked: Set<string>,
): Promise<Square[]> {
  // By country and city, so that a part is read once and few are in memory together.
  const sorted = [...places].sort(
    (a, b) => compareText(a.country, b.country) || compareText(a.city ?? '', b.city ?? ''),
  );
  const squares = new Map<string, Square>();
  for (const place of sorted) {
    const area = await areaOf(files, inUse, place);
    for (const key of area.files) asked.add(key);
    if (area.limit(categories) === 0) continue;
    for (const position of area.squares) {
      const name = area.index.squares[position]?.key ?? '';
      const id = `${place.country}/${name}`;
      const known = squares.get(id);
      if (known) known.areas.push(area);
      else {
        const hash = sha256(`${salt}\n${name}`);
        squares.set(id, { id, name, hash, index: area.index, position, areas: [area] });
      }
    }
  }
  return [...squares.values()].sort(
    (a, b) => compareText(a.hash, b.hash) || compareText(a.name, b.name) || compareText(a.id, b.id),
  );
}

/**
 * One page: see `page` of `createCatalogueReader`, which also leaves out the places staff took out of
 * the catalogue; here they still count for the size of the page and for the cursor. `releaseInUse` is
 * asked once, after everything that can be refused without it.
 */
export async function pageOf(
  files: CatalogueFiles,
  releaseInUse: () => Promise<ReleaseInUse>,
  search: PageSearch,
  salt: string,
  cursor: string | null,
): Promise<Page> {
  if (typeof salt !== 'string' || salt.length < 1 || salt.length > MAX_SALT)
    throw new CatalogueError('search_invalid', `a salt is 1 to ${MAX_SALT} characters`);
  const hash = searchHash(search, salt);
  const given = cursor === null ? null : decode(cursor, hash);
  const inUse = await releaseInUse();
  const { release } = inUse;
  // The files of another release may be gone: its walk starts again, in the release in use.
  const from = given?.release === release ? given : null;

  const categories = search.categories.length === 0 ? null : withChildren(search.categories);
  const asked = new Set<string>();
  const squares = await squaresOf(files, inUse, search, categories, salt, asked);
  // The square of a cursor is only compared: no file key is ever built from its text.
  const start = from ? squares.findIndex(({ id }) => id === from.square) : 0;
  if (start < 0) throw invalid();

  const places: CataloguePlace[] = [];
  const stop = (square: string, after: string): Page => ({
    places,
    next: encode(hash, { release, square, after }),
  });
  for (let at = start; at < squares.length; at += 1) {
    const square = squares[at] as Square;
    if (at > start && asked.size >= MAX_PAGE_FILES) return stop(square.id, '');
    const wanted = squareFile(square.index, square.position);
    asked.add(wanted.key);
    const after = at === start ? (from?.after ?? '') : '';
    const inFile = (await files.readFile(wanted)).places;
    const last = after === '' ? null : inFile.find(({ id }) => short(id) === after)?.id;
    if (last === undefined) throw invalid();
    const found = inFile
      .filter(
        (place) =>
          (last === null || compareText(place.id, last) > 0) &&
          (categories === null ||
            categories.has(place.category) ||
            place.otherCategories.some((category) => categories.has(category))) &&
          square.areas.some((area) => area.holds(place)),
      )
      .sort((a, b) => compareText(a.id, b.id));
    const room = MAX_PAGE_PLACES - places.length;
    // Copies: what is in memory is answered to every tenant and must stay as it is.
    for (const place of found.slice(0, room))
      places.push({ ...place, otherCategories: [...place.otherCategories] });
    if (found.length > room) return stop(square.id, short(places.at(-1)?.id ?? ''));
    const following = squares[at + 1];
    if (places.length === MAX_PAGE_PLACES && following) return stop(following.id, '');
  }
  return { places, next: null };
}
