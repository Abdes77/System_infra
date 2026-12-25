// Which error a person must settle, who that is and whether the change waits (Q41.1553, 4). It is
// asked only for errors that were not applied; the core sees to that (Q41.1519, 3).
import { PAGE_OPERATIONS } from './pages.ts';

export type PersonNeed = 'legal_name' | 'our_name' | 'verify_advertiser' | 'page_access';
type Origin = 'managed' | 'connected';
interface Person {
  who: 'tenant' | 'staff';
  need: PersonNeed;
  then: 'fail' | 'wait';
}

/** 'account': staff in a managed account, the tenant in a connected one. */
type Row = [who: Person['who'] | 'account', need: PersonNeed, then: Person['then']];

const NAME_REFUSED: Row = ['tenant', 'legal_name', 'fail'];
const VERIFY: Row = ['account', 'verify_advertiser', 'fail'];
const PAGE_ACCESS: Row = ['account', 'page_access', 'wait'];

const OURS: ReadonlyMap<string, Row> = new Map<string, Row>([
  ['dsa_name_missing', ['tenant', 'legal_name', 'wait']],
  ['our_name_missing', ['staff', 'our_name', 'wait']],
  ['dsa_name_too_long', NAME_REFUSED],
  ['dsa_unclear', NAME_REFUSED],
]);
/** The long numbers: Meta does not say whether one is a code or a subcode. */
const LONG: ReadonlyMap<number, Row> = new Map<number, Row>([
  [3858079, NAME_REFUSED],
  [3858081, NAME_REFUSED],
  [3858152, NAME_REFUSED],
  [3858634, VERIFY],
  [3858636, VERIFY],
]);
/** In a managed account the Page is also ours to reach when an ad or its ad set is made. */
const MANAGED_PAGE_OPERATIONS: ReadonlySet<string> = new Set(['createAd', 'createAdGroup']);

function rowOf(code: string, operation: string, origin: Origin): Row | undefined {
  const [, first, second] = /^(\d+)(?:\/(\d+))?$/.exec(code) ?? [];
  if (first === undefined) return OURS.get(code);
  const long = LONG.get(Number(first)) ?? LONG.get(Number(second));
  if (long) return long;
  // 10 and 200 to 299 count before the slash only.
  const number = Number(first);
  if (number !== 10 && !(number >= 200 && number <= 299)) return undefined;
  const ofPage =
    PAGE_OPERATIONS.has(operation) ||
    (origin === 'managed' && MANAGED_PAGE_OPERATIONS.has(operation));
  return ofPage ? PAGE_ACCESS : undefined;
}

export function personFor(code: string, at: { operation: string; origin: Origin }): Person | null {
  const row = rowOf(code, at.operation, at.origin);
  if (!row) return null;
  const [who, need, then] = row;
  const account = at.origin === 'managed' ? 'staff' : 'tenant';
  return { who: who === 'account' ? account : who, need, then };
}
