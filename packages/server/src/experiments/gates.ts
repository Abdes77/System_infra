// The two gates of a test: may it start, may its shares change. Both refuse every kind with
// `no_guard` until the limits of track TAB3 replace them. The only way through is
// `passGatesForTests`, which works in a software test alone: no variable and no option opens a gate.
import type { SqlRunner } from '@erp/db';
import type { Goal, Json, Scope, Stage, TestVersion } from '@erp/experiments';
import type { By } from './by.ts';
import { inSoftwareTest } from './kinds.ts';

export interface GateTest {
  id: string;
  scope: Scope;
  kind: string;
  subject: string;
  origin: 'ai' | 'staff' | 'kind';
  delivery: 'drawn' | 'outside';
  watchedBy: 'engine' | 'kind';
  versions: readonly TestVersion[];
  stages: readonly Stage[];
  goals: readonly Goal[];
  minDays: number;
  maxDays: number;
  rev: number;
}

export type GateAnswer =
  | { ok: true; limitsRev?: number; waived?: readonly string[] }
  | { ok: false; code: string; detail?: Json };

interface OpenedGate {
  start?: typeof startGate;
  stage?: typeof stageGate;
}

/** The gates tests opened, per kind; the last one opened answers. */
const opened = new Map<string, OpenedGate[]>();

function openedFor(kind: string): OpenedGate | undefined {
  // Asked again here: outside a software test nothing gets through, whatever was opened.
  return inSoftwareTest() ? opened.get(kind)?.at(-1) : undefined;
}

const refused = (): GateAnswer => ({ ok: false, code: 'no_guard' });

/** `run`: the transaction of the start (so that track TAB3 can lock and read limits in it), who starts, what was confirmed. */
export async function startGate(
  test: GateTest,
  run?: { tx: SqlRunner; by: By; confirm?: { codes: readonly string[]; rev: number } },
): Promise<GateAnswer> {
  const gate = openedFor(test.kind);
  if (!gate) return refused();
  return gate.start ? gate.start(test, run) : { ok: true };
}

export async function stageGate(
  test: GateTest,
  shares: Stage['shares'],
  by: By,
  run?: { tx: SqlRunner },
): Promise<GateAnswer> {
  const gate = openedFor(test.kind);
  if (!gate) return refused();
  return gate.stage ? gate.stage(test, shares, by, run) : { ok: true };
}

/**
 * Test seam: lets one kind through both gates (or answers with `gate`); answers the undo. Throws
 * outside a software test. index.ts does not export it.
 */
export function passGatesForTests(kind: string, gate: OpenedGate = {}): () => void {
  if (!inSoftwareTest()) throw new Error('passGatesForTests: only a software test opens a gate');
  const mine = { ...gate };
  opened.set(kind, [...(opened.get(kind) ?? []), mine]);
  return () => {
    const rest = (opened.get(kind) ?? []).filter((other) => other !== mine);
    if (rest.length > 0) opened.set(kind, rest);
    else opened.delete(kind);
  };
}
