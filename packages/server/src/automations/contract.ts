// What an automation gets and gives on the server (track TSI1, docs/design/part-44.md section 7,
// autobuild/archive/TSI1/steps/TSI1-contract.md D). Types only; the rules of versions are in `@erp/automations`.
import type { Act, ActAnswer, Content } from '@erp/automations';
import type { TenantDb, TenantWriteTx } from '@erp/db';

/** How a run ended. `quiet`: for a reason that is not the version's fault, or named in `quietEnds`. */
export type UnitOutcome = ({ ok: true } | { ok: false; code: string } | { quiet: true }) & {
  tokens?: number;
};

/** A figure that is there is finished; `value` null: finished without a value. */
export interface UnitFigure {
  value: number | null;
  at: string;
  raw?: number;
}

/** What one version did for one case unit. */
export interface UnitRow {
  key: string;
  unit: string;
  number: number;
  trialId: string;
  arm: 'new' | 'old' | null;
  stage: number;
  beganAt: string;
  runs: number;
  failures: number;
  figures: Readonly<Record<string, UnitFigure>>;
  /** The figures (never a grade) that are finished now and have no entry yet. */
  due: readonly string[];
}

export interface UnitResult {
  unit: UnitRow;
  figure: string;
  value: number | null;
  raw?: number;
}

/** What the code of an automation answers when the platform asks. */
export interface AutomationServer {
  /** What became of past units of this tenant. Records only through the record store. */
  results(db: TenantDb, units: readonly UnitRow[]): Promise<UnitResult[]>;
}

/** The version one run uses. */
export interface PickedVersion {
  /** 0: the base of this process; nothing is recorded for it. */
  number: number;
  content: Content;
  /** 'knowledge.extract@12', for the run's own record. */
  label: string;
  mayAct(act: Act): Promise<ActAnswer>;
  /**
   * Once per run, inside the automation's own transaction. It never throws for a fault of its own
   * write (a savepoint).
   */
  noteRun(tx: TenantWriteTx, outcome: UnitOutcome): Promise<void>;
}
