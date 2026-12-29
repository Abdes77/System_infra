// A header of over 10,000 signs as it is written, blanks included, is no name (TIMPAS08C1, Q40.64):
// what `openOf` reads off a plan says of it what the rules say, and no turn of a model is spent on
// it. On the stand-in: no model is asked anything.
import {
  detectColumns,
  loadDictionary,
  type ProposeHints,
  planSchema,
  proposePlan,
  type TargetField,
  type TargetType,
} from '@erp/intake';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AskModelInput, askModel, setMockFixtures } from '../../src/adapters/model.ts';
import { intakeAiHooks, type ProposeInput, proposeWithModel } from '../../src/intake/ai-map.ts';
import { openOf } from '../../src/intake/ai-map-open.ts';
import type { MapTable } from '../../src/intake/ai-map-request.ts';
import type { TenantState } from '../../src/middleware/context.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const dictionary = loadDictionary(['en', 'sv']);
const HINTS: ProposeHints = { defaultCountry: 'SE', defaultCurrency: 'SEK' };
const MAX_NAME = 10_000;
const padded = (header: string, length: number) => header.padEnd(length);

const field = (key: string, label: string, over: Partial<TargetField> = {}): TargetField => ({
  key,
  labels: [label],
  type: 'text',
  required: false,
  writable: true,
  indexed: false,
  ...over,
});
const TARGETS: TargetType[] = [
  {
    key: 'order',
    labels: ['Order'],
    fields: [
      field('buyer', 'Buyer firm', { type: 'reference', referenceTo: 'firm' }),
      field('note', 'Remark'),
    ],
  },
  { key: 'firm', labels: ['Firm'], fields: [field('title', 'Firm title')] },
];
const TYPES = { Orders: 'order', Firms: 'firm' };

function mapTable(name: string, cells: Record<string, string[]>): MapTable {
  const lists = Object.values(cells);
  const table = {
    name,
    columns: Object.keys(cells),
    rows: (lists[0] ?? []).map((_, r) => lists.map((list) => list[r] ?? null)),
  };
  return { table, profiles: detectColumns(table) };
}
const FIRMS = { 'Firm title': ['Alfa', 'Beta'] };
/** Orders that name firms which are not in the file, under these headers. */
const file = (...headers: string[]): MapTable[] => [
  mapTable('Orders', {
    ...Object.fromEntries(headers.map((header) => [header, ['Gamma', 'Delta']])),
    Remark: ['by post', 'by train'],
  }),
  mapTable('Firms', FIRMS),
];
const rulesOf = (tables: MapTable[]) =>
  proposePlan({ tables, targets: TARGETS, dictionary, hints: HINTS, types: TYPES });
const read = (tables: MapTable[]) =>
  openOf({ tables, targets: TARGETS, plan: rulesOf(tables).plan, dictionary });
const open = (kind: 'column_unmatched' | 'reference_unresolved', column: string) => ({
  kind,
  table: 'Orders',
  column,
});

describe('long header: what is open, read off a plan', () => {
  it('long header: one that means a reference is unmatched, as the rules say', () => {
    const over = padded('Buyer firm', MAX_NAME + 1);
    const tables = file(over);
    expect(rulesOf(tables).open).toEqual([open('column_unmatched', over)]);
    expect(read(tables)).toEqual([open('column_unmatched', over)]);
  });

  it('long header: one of 10,000 signs is a name, and its reference is unresolved', () => {
    const allowed = padded('Buyer firm', MAX_NAME);
    const tables = file(allowed);
    expect(rulesOf(tables).open).toEqual([open('reference_unresolved', allowed)]);
    expect(read(tables)).toEqual([open('reference_unresolved', allowed)]);
  });

  it('long header: it takes the reference from no other column', () => {
    const over = padded('Buyer firm', MAX_NAME + 1);
    for (const headers of [
      [over, 'Buyer firm'],
      ['Buyer firm', over],
    ]) {
      const tables = file(...headers);
      const expected = headers.map((header) =>
        open(header === over ? 'column_unmatched' : 'reference_unresolved', header),
      );
      expect(rulesOf(tables).open).toEqual(expected);
      expect(read(tables)).toEqual(expected);
    }
  });
});

describe('long header: the call', () => {
  const defaults = { ...intakeAiHooks };
  let sent: AskModelInput[] = [];
  beforeEach(() => {
    sent = [];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setMockFixtures([{ match: '', steps: [{ object: { tables: [], unsure: [] } }] }]);
    Object.assign(intakeAiHooks, {
      ask: (input: AskModelInput) => {
        sent.push(input);
        return askModel(input);
      },
      ready: () => true,
      runtime: {
        get: async () =>
          ({
            status: 'active',
            features: ['intake.ai'],
            limits: {},
            billing: { stage: 'ok' },
          }) as unknown as TenantState,
      },
      quota: async () => null,
      countDaily: async () => true,
      writeUsage: async () => {},
    });
  });
  afterEach(() => {
    Object.assign(intakeAiHooks, defaults);
    setMockFixtures([]);
    vi.restoreAllMocks();
  });

  /** Calls with what a project stores until nothing is left to ask. */
  async function toTheEnd(tables: MapTable[]) {
    const input: ProposeInput = {
      ...{ tenantId: 'tenant-under-test', userId: 'user-under-test', samples: 'examples' },
      ...{ tables, targets: TARGETS, dictionary, hints: HINTS },
    };
    const results = [];
    let goOn: ProposeInput['goOn'] = { plan: rulesOf(tables).plan };
    do {
      expect(results.length).toBeLessThan(5);
      const result = await proposeWithModel({ ...input, goOn });
      expect(planSchema.safeParse(result.plan).success).toBe(true);
      results.push(result);
      goOn = JSON.parse(
        JSON.stringify({ plan: result.plan, stillToAsk: result.stillToAsk }),
      ) as ProposeInput['goOn'];
    } while (results.at(-1)?.stillToAsk.length);
    return results;
  }

  it('long header: it does not make the call ask twice', async () => {
    const over = padded('Buyer firm', MAX_NAME + 1);
    const results = await toTheEnd(file(over, 'Zorg'));
    // One turn, about the other column; the long one stays open for a person.
    expect(results).toHaveLength(1);
    expect(sent).toHaveLength(1);
    const [message] = sent[0]?.messages ?? [];
    expect(JSON.stringify(message)).toContain('Zorg');
    expect(JSON.stringify(message)).not.toContain(over);
    expect(results[0]?.open).toContainEqual(open('column_unmatched', over));
  });

  it('long header: alone it makes the call ask nothing at all', async () => {
    const over = padded('Buyer firm', MAX_NAME + 1);
    const results = await toTheEnd(file(over));
    expect(results).toHaveLength(1);
    expect(sent).toEqual([]);
    expect(results[0]?.open).toEqual([open('column_unmatched', over)]);
  });
});
