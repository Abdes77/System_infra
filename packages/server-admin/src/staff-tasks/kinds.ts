// The closed list of the kinds of staff task (track T12H). A task row names a kind and gives its
// input; what is done is the code here, never SQL or a command from the row. Each kind registers
// itself when its module loads. A process takes tasks of the kinds it knows only, so a host on an
// older build leaves a new kind to the others.
import type { StaffPermission } from '@erp/api-contract-admin';
import type { SqlRunner } from '@erp/db';
import type { StaffTenantAccess } from './access-log.ts';

/** What the work of a task is told beside its input. */
export interface StaffTaskContext {
  taskId: string;
  tenantId: string | null;
  staffId: string;
  /** The id of the request that asked. */
  requestId: string;
  /** Milliseconds this run may still use: until its lease or the budget of its pass ends. */
  left(): number;
}

export interface StaffTaskAnswer<O = unknown> {
  /** What the procedure answers: JSON values only, since it travels through the task's row. */
  output: O;
  /** What the request's own audit row says, where the procedure says more than its input. */
  audit?: { target?: string | null; detail?: Record<string, unknown> };
}

export interface StaffTaskKind<I = unknown, O = unknown> {
  /** The dotted path of the procedure that asks. */
  name: string;
  /** What the staff member must still hold when the task runs: the permission of the procedure. */
  permission: StaffPermission;
  /** The row in the tenant's own log (`staff_access.<access>`); null: none is written. */
  access: StaffTenantAccess | null;
  /** A `write` runs at most once (but see `again`); a `read` whose runner died may run again. */
  mode: 'read' | 'write';
  /**
   * A `write` that is taken up again when its runner died, as a `read` is, because each part of it is
   * skipped once it is done. Only `tenants.provision` is one: `provision` of `@erp/server` ends a
   * half-made workspace as the same workspace, and half a workspace serves nobody. Every other write is
   * `interrupted` then, for a person to decide.
   */
  again?: boolean;
  /** How long it takes at most, in milliseconds; default `STAFF_TASK_TAKES_MS`. */
  takesMs?: number;
  /**
   * Two requests are never one task, though they ask the same: each is another act, as a second booking
   * of the same amount is. The row's input, an object, then holds `requestId` beside its own members,
   * so that only the same request sent again joins its open task. That member serves the comparison
   * alone; the work takes the id from its context. Default: equal open questions are one task.
   */
  perRequest?: boolean;
  /**
   * The tenant the input is about, from the kind's own data and never from the task's row; null when
   * there is none (any more). The runner refuses a task whose row says another.
   */
  tenantOf(input: I): string | null | Promise<string | null>;
  /** The databases it opens; default the one of its tenant. A host takes it when it reaches all. */
  databasesOf?(input: I): readonly string[] | Promise<readonly string[]>;
  /** A host takes it when it reaches one of them: the work says itself which it did not reach. */
  anyDatabase?: boolean;
  /**
   * What is done when the task ends without an answer, failed, expired or interrupted for good: on the
   * platform alone, as taking back what the request made for the work. In the transaction that ends the task, and only for a row that
   * says what its audit row says.
   */
  withoutAnswer?(input: I, tx: SqlRunner): Promise<void>;
  /**
   * The work, inside `withTickReach`: it names no role. It answers, or throws what the handler would
   * throw: an `ORPCError` of the contract, or any error.
   */
  run(input: I, context: StaffTaskContext): Promise<StaffTaskAnswer<O>>;
}

export const STAFF_TASK_TAKES_MS = 5_000;
/** The longest a kind may take: far below the lease (`store.ts`) and within a cron call. */
export const STAFF_TASK_TAKES_MAX_MS = 15_000;

const registered = new Map<string, StaffTaskKind>();

/** Adds a kind; one name has one kind. */
export function registerStaffTaskKind<I, O>(kind: StaffTaskKind<I, O>): void {
  const known = registered.get(kind.name);
  if (known && known !== (kind as unknown)) {
    throw new Error(`staff task kind ${kind.name} is registered twice`);
  }
  if (takesOf(kind) > STAFF_TASK_TAKES_MAX_MS) {
    throw new Error(`staff task kind ${kind.name} may take ${STAFF_TASK_TAKES_MAX_MS} ms at most`);
  }
  registered.set(kind.name, kind as unknown as StaffTaskKind);
}

/** Whether a task of the kind may run again after its runner died. */
export const runsAgain = (kind: Pick<StaffTaskKind, 'mode' | 'again'>): boolean =>
  kind.mode === 'read' || kind.again === true;

export const staffTaskKinds = (): StaffTaskKind[] => [...registered.values()];
export const staffTaskKind = (name: string): StaffTaskKind | undefined => registered.get(name);
export const takesOf = (kind: Pick<StaffTaskKind, 'takesMs'>): number =>
  kind.takesMs ?? STAFF_TASK_TAKES_MS;
