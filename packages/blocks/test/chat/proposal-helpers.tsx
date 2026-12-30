// A runtime and a fake `Decisions` for the cards of proposed changes: records of the type `item`
// served from memory, the card drawn inside an answer as the chat draws it.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { vi } from 'vitest';
import {
  type AskPart,
  type BlockRuntime,
  BlockRuntimeContext,
  type LabelsState,
  type RecordState,
} from '../../src';
import { AnswerParts } from '../../src/blocks/chat/AnswerParts.tsx';
import type { Decision, Decisions } from '../../src/blocks/chat/decisions.ts';
import type { ProposalPart } from '../../src/blocks/chat/proposal.ts';
import type { Mounted } from '../contract/helpers.tsx';
import { itemType, QTY, row, STATUS, TITLE, TYPE } from '../list/helpers.tsx';

export const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
export const OTHER = '0190a2c4-0000-7000-8000-0000000000fe';
export const UNTIL = '2030-01-02T12:00:00.000Z';

export const extraField = (n: number, type: ResolvedField['type'], name: string, more = {}) =>
  ({
    id: `0190a2c4-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`,
    key: `x_extra${n}`,
    typeId: TYPE,
    type,
    name: { en: name },
    order: 100 + n,
    readonly: false,
    ...more,
  }) as ResolvedField;

export const typeWith = (...fields: ResolvedField[]): ResolvedRecordType => {
  const type = itemType();
  return { ...type, fields: [...type.fields, ...fields] };
};

export interface World {
  type: ResolvedRecordType;
  rows: RecordRow[];
  /** What `useRecord` answers beside the row. */
  status: RecordState['status'];
  labels: Record<string, string>;
  /** What `useLabels` answers beside the labels. */
  labelStatus: LabelsState['status'];
  refetch: ReturnType<typeof vi.fn<() => void>>;
  runtime: BlockRuntime;
}

export function world(options: { type?: ResolvedRecordType; rows?: RecordRow[] } = {}): World {
  const unused = (): never => {
    throw new Error('not used by this test');
  };
  const rows = options.rows ?? [row(1)];
  const out: World = {
    type: options.type ?? itemType(),
    rows,
    status: 'success',
    labels: Object.fromEntries(rows.map((r) => [r.id, String(r.values[TITLE])])),
    labelStatus: 'success',
    refetch: vi.fn<() => void>(),
    runtime: undefined as unknown as BlockRuntime,
  };
  out.runtime = {
    features: ['core', 'ai.chat'],
    recordTypes: [out.type],
    useRecords: () => ({
      status: out.status,
      rows: out.rows,
      error: null,
      hasMore: false,
      loadMore: () => {},
      refetch: out.refetch,
    }),
    useRecord: (_typeId, id) => ({
      status: id === null ? 'success' : out.status,
      row:
        id === null || out.status !== 'success'
          ? null
          : (out.rows.find((r) => r.id === id) ?? null),
      error: null,
      refetch: out.refetch,
    }),
    useLabels: (_typeId, ids) => ({
      status: out.labelStatus,
      labels: Object.fromEntries(
        ids.flatMap((id) => (out.labels[id] ? [[id, out.labels[id] ?? '']] : [])),
      ),
    }),
    useTotals: unused,
    useAction: unused,
    usePageScope: unused,
  };
  return out;
}

export function fakeDecisions() {
  return {
    of: vi.fn((_id: string): Decision | undefined => undefined),
    confirm: vi.fn(),
    dismiss: vi.fn(),
    checkAgain: vi.fn(),
    askAgain: null as Decisions['askAgain'],
    say: vi.fn(),
    settledIn: vi.fn(() => []),
  } satisfies Decisions;
}

export const proposal = (more: Partial<ProposalPart> = {}): ProposalPart => ({
  kind: 'proposal',
  proposalId: '0190a2c4-0000-7000-8000-0000000000aa',
  action: 'update',
  state: 'proposed',
  expiresAt: UNTIL,
  typeId: TYPE,
  recordId: row(1).id,
  values: { [TITLE]: 'New name', [QTY]: 5, [STATUS]: 'closed' },
  ...more,
});

export async function show(
  page: Mounted,
  parts: AskPart[],
  w: World = world(),
  decisions: Decisions | null = fakeDecisions(),
) {
  await page.render(
    <BlockRuntimeContext.Provider value={w.runtime}>
      <AnswerParts
        message={{ key: 'm', seq: 2, role: 'assistant', parts, stopped: 'done', withheld: false }}
        question="q"
        decisions={decisions}
      />
    </BlockRuntimeContext.Provider>,
  );
}

export const card = (page: Mounted) => page.host.querySelector('[data-slot="proposal-card"]');
export const button = (page: Mounted, name: string) =>
  [...page.host.querySelectorAll('button')].find((b) => b.textContent === name);
/** The cells of the table of the card, row by row; the narrow card says the same as pairs. */
export const cells = (page: Mounted) =>
  [...page.host.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent));
export const heads = (page: Mounted) =>
  [...page.host.querySelectorAll('thead th')].map((h) => h.textContent);

/** What a person or a screen reader gets: texts and every attribute but the addresses. */
export function everythingSaid(page: Mounted): string {
  const out = [page.host.textContent ?? ''];
  for (const el of page.host.querySelectorAll('*')) {
    for (const a of el.attributes) if (a.name !== 'href') out.push(a.value);
  }
  return out.join(' ');
}
