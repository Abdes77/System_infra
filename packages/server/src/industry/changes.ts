// The row of a command that changes the layers of a workspace (`tenant.industry_changes`, migration
// 4801; docs/design/part-48.md 3.3): what was asked, how far it got and what was answered. Every
// step of `installLayers` writes its state here in the transaction that does the step, so a command
// that stopped anywhere goes on by its id and never does a step twice. Only this file reads and
// writes the table.
import { isDeepStrictEqual } from 'node:util';
import type { Pin } from '@erp/config';
import {
  type Actor,
  commitChange,
  ForbiddenError,
  type Json,
  type OutboxEvent,
  type SqlRunner,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { StillAssigned } from './holders.ts';

/**
 * Who asks: a member, a staff member (from the staff API only), a signup, or the repair, which puts
 * back what a rollback took away though it had data. `restored`: the workspace was restored from a copy
 * since, so what its members hold is as old as that copy.
 */
export type InstallBy =
  | { user: string }
  | { staff: string }
  | { system: 'signup' }
  | { system: 'repair'; restored?: true };

export const isRepair = (by: InstallBy): by is Extract<InstallBy, { system: 'repair' }> =>
  'system' in by && by.system === 'repair';

export interface RoleSet {
  userId: string;
  roleIds: string[];
}
export interface RefusedRole {
  userId: string;
  roleId: string;
  code: string;
}

/** The whole input of a command but its id and its workspace, in one form (`askedOf`). */
export interface Asked {
  by: InstallBy;
  add: Pin[];
  /** Of a repair only: layers to raise. */
  upgrade?: Pin[];
  /** The template of the pack that is active afterwards; null: as the pins say. */
  activate: string | null;
  roles: RoleSet[];
  /** As it was given last: no part of what the command is (`sameAsked`). */
  expectedVersion: number;
}

export interface InstallAnswer {
  /** The version the command wrote. */
  version: number;
  changeId: string;
  /** What each person got, one entry a person. */
  given: RoleSet[];
  /** What was not given, role by role, and why. */
  refused: RefusedRole[];
  /** Old assignments of members, taken off before their role came back. */
  revoked: RoleSet[];
  /** Roles in somebody's hands that the version changed; a member covers each of them. */
  widened: string[];
  /** Roles that came back while something other than a member still named them, with the places. */
  stillAssigned: StillAssigned[];
}

export type ChangeKind = 'apply' | 'change' | 'add_modules' | 'undo' | 'repair';
export type ChangeState = 'planned' | 'written' | 'done' | 'undone';

/** Whose roles a step settles: those of an administrator, or a set somebody asked for. */
export type RoleStep = 'admins' | 'asked';

/** The column `roles`. */
interface RoleProgress {
  /** The roles for admins that the version brings: live in it and not in the one before. */
  admins: string[];
  /** `<step>:<user id>` of everybody whose roles were given. */
  settled: string[];
  /** The old assignments the command took off, kept here until there is an answer. */
  revoked: RoleSet[];
}

export interface IndustryChange {
  id: string;
  commandId: string;
  state: ChangeState;
  asked: Asked;
  answer: InstallAnswer | null;
  /** Of a refused command: the issues, given again to whoever sends it again. */
  issues: ValidationIssue[];
  reason: string | null;
  roles: RoleProgress;
}

export type InstallConflictReason =
  /** The id of the command was used for something else. */
  | 'command_reused'
  /** The layers of the command were taken back before its roles were given. */
  | 'rolled_back';

/** A command that cannot go on as it was sent. */
export class InstallConflictError extends Error {
  readonly code = 'CONFLICT';
  constructor(readonly reason: InstallConflictReason) {
    super(`installing layers: ${reason}`);
    this.name = 'InstallConflictError';
  }
}

/** Another run of the same command did this step already: nothing is written, the row says more. */
export class StepTaken extends Error {}

type Tx = SqlRunner & { readonly tenantId: string };

const json = <T>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;

const COLUMNS = `id::text as id, command_id, state, asked, answer, reason, roles`;

function changeOf(row: Record<string, unknown>): IndustryChange {
  const answer = json<InstallAnswer | { issues: ValidationIssue[] } | null>(row.answer);
  const refused = answer !== null && 'issues' in answer;
  const roles = json<Partial<RoleProgress>>(row.roles);
  return {
    id: String(row.id),
    commandId: String(row.command_id),
    state: row.state as ChangeState,
    asked: json<Asked>(row.asked),
    answer: refused ? null : answer,
    issues: refused ? answer.issues : [],
    reason: row.reason === null ? null : String(row.reason),
    roles: {
      admins: roles.admins ?? [],
      settled: roles.settled ?? [],
      revoked: roles.revoked ?? [],
    },
  };
}

/** The row of a command, locked until the transaction ends with `lock`; null: there is none. */
async function readChange(tx: Tx, commandId: string, lock = false): Promise<IndustryChange | null> {
  const [row] = await tx.query(
    `select ${COLUMNS} from tenant.industry_changes
      where tenant_id = $1::uuid and command_id = $2 ${lock ? 'for update' : ''}`,
    [tx.tenantId, commandId],
  );
  return row ? changeOf(row) : null;
}

export const changeByCommand = (db: TenantDb, commandId: string): Promise<IndustryChange | null> =>
  db.read((tx) => readChange(tx, commandId));

/** A command that was not brought to its end, and how long ago it was first asked for. */
export interface OpenChange {
  change: IndustryChange;
  ageMs: number;
}
/** The commands of a company that are `planned` or `written`, the oldest first. */
export const openChanges = (db: TenantDb): Promise<OpenChange[]> =>
  db.read(async (tx) => {
    const rows = await tx.query(
      `select ${COLUMNS}, extract(epoch from now() - at) * 1000 as age_ms
         from tenant.industry_changes
        where tenant_id = $1::uuid and state in ('planned', 'written') order by at, id`,
      [tx.tenantId],
    );
    return rows.map((row) => ({ change: changeOf(row), ageMs: Number(row.age_ms) }));
  });

/** Whether a command wrote this version: its roles are then the command's own (`./roles.ts`). */
export const writtenByCommand = (db: TenantDb, version: number): Promise<boolean> =>
  db.read(async (tx) => {
    const rows = await tx.query(
      `select 1 from tenant.industry_changes
        where tenant_id = $1::uuid and to_version = $2 limit 1`,
      [tx.tenantId, version],
    );
    return rows.length > 0;
  });

/** The row of a command for its next step, locked; `StepTaken` when it is in no state of `from`. */
async function takeStep(
  tx: TenantWriteTx,
  commandId: string,
  from: readonly ChangeState[],
): Promise<IndustryChange> {
  const change = await readChange(tx, commandId, true);
  if (!change || !from.includes(change.state)) throw new StepTaken();
  return change;
}

/** One write of the row alone, with its audit row and event. */
function writeRow<T extends { id: string }>(
  db: TenantDb,
  actor: Actor,
  action: string,
  changeId: string,
  apply: (tx: TenantWriteTx) => Promise<T>,
  detail: (result: T) => { [key: string]: Json },
  more: readonly OutboxEvent[] = [],
): Promise<T> {
  return commitChange(db, {
    actor,
    action: `industry.${action}`,
    object: { kind: 'industry_change', id: changeId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: detail,
    events: () => [{ topic: 'industry.change', payload: { changeId, step: action } }, ...more],
  });
}

/** Whether two inputs are the same command. The version it was planned on is not part of it. */
const sameAsked = (a: Asked, b: Asked): boolean =>
  isDeepStrictEqual({ ...a, expectedVersion: 0 }, { ...b, expectedVersion: 0 });

/**
 * Step 1: the row of the command, new or as an earlier call left it. The same id with other content
 * is `command_reused`. One that is still `planned` takes the `expectedVersion` given now.
 *
 * Of a repair nothing is compared: as long as it wrote nothing, or what it wrote was taken back, it is
 * planned anew with the content given now.
 *
 * `events` of `first` are written with a new row.
 */
export async function takeCommand(
  db: TenantDb,
  actor: Actor,
  commandId: string,
  asked: Asked,
  first: { kind: ChangeKind; packBefore: string | null; events: readonly OutboxEvent[] },
): Promise<IndustryChange> {
  const id = newId();
  if (!(await changeByCommand(db, commandId))) {
    await writeRow(
      db,
      actor,
      'planned',
      id,
      async (tx) => {
        const rows = await tx.query(
          `insert into tenant.industry_changes
             (tenant_id, id, by_user, by_staff, kind, from_version, pack_before, command_id, asked)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7::uuid, $8, $9::text::jsonb)
           on conflict (tenant_id, command_id) do nothing returning id`,
          [
            tx.tenantId,
            id,
            'user' in asked.by ? asked.by.user : null,
            'staff' in asked.by ? asked.by.staff : null,
            first.kind,
            asked.expectedVersion,
            first.packBefore,
            commandId,
            JSON.stringify(asked),
          ],
        );
        // Another call with this id was first: its row is read below.
        if (rows.length === 0) throw new StepTaken();
        return { id };
      },
      () => ({ commandId, kind: first.kind }),
      first.events,
    ).catch(unlessTaken);
  }
  const change = await changeByCommand(db, commandId);
  if (!change) throw new Error('the row of the command is missing');
  if (isRepair(asked.by) && isRepair(change.asked.by)) {
    return planAnew(db, actor, change, asked, first.packBefore);
  }
  if (!sameAsked(change.asked, asked)) throw new InstallConflictError('command_reused');
  if (change.state !== 'planned' || change.asked.expectedVersion === asked.expectedVersion) {
    return change;
  }
  await writeRow(
    db,
    actor,
    'planned_again',
    change.id,
    async (tx) => {
      await takeStep(tx, commandId, ['planned']);
      await tx.query(
        `update tenant.industry_changes set asked = $3::text::jsonb, from_version = $4
          where tenant_id = $1::uuid and command_id = $2`,
        [tx.tenantId, commandId, JSON.stringify(asked), asked.expectedVersion],
      );
      return change;
    },
    () => ({ commandId, expectedVersion: asked.expectedVersion }),
  ).catch(unlessTaken);
  return (await changeByCommand(db, commandId)) ?? change;
}

/** Step 1 of a repair that has its row: planned with this content, unless its version is live. */
async function planAnew(
  db: TenantDb,
  actor: Actor,
  change: IndustryChange,
  asked: Asked,
  packBefore: string | null,
): Promise<IndustryChange> {
  if (change.state === 'written' || change.state === 'done') return change;
  if (change.state === 'planned' && isDeepStrictEqual(change.asked, asked)) return change;
  const { id, commandId } = change;
  await writeRow(
    db,
    actor,
    'planned_again',
    id,
    async (tx) => {
      const { roles } = await takeStep(tx, commandId, ['planned', 'undone']);
      await tx.query(
        `update tenant.industry_changes
            set state = 'planned', asked = $3::text::jsonb, from_version = $4, to_version = null,
                pack_before = $5::uuid, pack_after = null, modules_added = '{}',
                roles = $6::text::jsonb, answer = null, reason = null
          where tenant_id = $1::uuid and command_id = $2`,
        [
          ...[tx.tenantId, commandId, JSON.stringify(asked), asked.expectedVersion, packBefore],
          JSON.stringify({ admins: [], settled: [], revoked: roles.revoked }),
        ],
      );
      return change;
    },
    () => ({ commandId, expectedVersion: asked.expectedVersion }),
  ).catch(unlessTaken);
  return (await changeByCommand(db, commandId)) ?? change;
}

/** For `catch`: a step another run of the command did is no error; the row says how it stands. */
export function unlessTaken(error: unknown): void {
  if (!(error instanceof StepTaken)) throw error;
}

/** The sets with the roles of `more` in them, one entry a person. */
function withRoles(sets: readonly RoleSet[], { userId, roleIds }: RoleSet): RoleSet[] {
  const all = new Set([...(sets.find((s) => s.userId === userId)?.roleIds ?? []), ...roleIds]);
  return [...sets.filter((s) => s.userId !== userId), { userId, roleIds: [...all].sort() }];
}

/** Before step 2, in the transaction that takes old assignments off a person: the row says which. */
export async function markRevoked(
  tx: TenantWriteTx,
  commandId: string,
  set: RoleSet,
): Promise<void> {
  const { roles } = await takeStep(tx, commandId, ['planned']);
  await tx.query(
    `update tenant.industry_changes set roles = $3::text::jsonb
      where tenant_id = $1::uuid and command_id = $2`,
    [
      ...[tx.tenantId, commandId],
      JSON.stringify({ ...roles, revoked: withRoles(roles.revoked, set) }),
    ],
  );
}

/** Step 2, in the transaction that writes the version: the row says which one and what it brought. */
export async function markWritten(
  tx: TenantWriteTx,
  commandId: string,
  written: {
    /** What the version was made of. */
    asked: Asked;
    kind: ChangeKind;
    fromVersion: number;
    version: number;
    packBefore: string | null;
    packAfter: string | null;
    modulesAdded: readonly string[];
    admins: readonly string[];
    widened: readonly string[];
    stillAssigned: readonly StillAssigned[];
  },
): Promise<void> {
  const { id, roles: before } = await takeStep(tx, commandId, ['planned']);
  const { revoked } = before;
  const answer: InstallAnswer = {
    ...{ version: written.version, changeId: id },
    ...{ given: [], refused: [], revoked, widened: [...written.widened] },
    stillAssigned: [...written.stillAssigned],
  };
  const roles: RoleProgress = { admins: [...written.admins], settled: [], revoked };
  await tx.query(
    `update tenant.industry_changes
        set state = 'written', kind = $3, from_version = $4, to_version = $5, pack_before = $6::uuid,
            pack_after = $7::uuid, modules_added = $8::text[], roles = $9::text::jsonb,
            answer = $10::text::jsonb, asked = $11::text::jsonb
      where tenant_id = $1::uuid and command_id = $2`,
    [
      ...[tx.tenantId, commandId, written.kind, written.fromVersion, written.version],
      ...[written.packBefore, written.packAfter, [...written.modulesAdded]],
      ...[JSON.stringify(roles), JSON.stringify(answer), JSON.stringify(written.asked)],
    ],
  );
}

/** Whether the roles of a person were given in this step already, by this call or an earlier one. */
export const isSettled = (change: IndustryChange, step: RoleStep, userId: string): boolean =>
  change.roles.settled.includes(`${step}:${userId}`);

/**
 * Step 3, in the transaction that gives a person their roles: the row says so. A role somebody takes
 * off later is therefore never given again by the same command.
 */
export async function markGiven(
  tx: TenantWriteTx,
  commandId: string,
  step: RoleStep,
  { userId, roleIds }: { userId: string; roleIds: readonly string[] },
): Promise<void> {
  const change = await takeStep(tx, commandId, ['written']);
  if (!change.answer || isSettled(change, step, userId)) throw new StepTaken();
  const answer: InstallAnswer = {
    ...change.answer,
    given: withRoles(change.answer.given, { userId, roleIds: [...roleIds] }),
  };
  const settled = [...change.roles.settled, `${step}:${userId}`];
  await tx.query(
    `update tenant.industry_changes set answer = $3::text::jsonb, roles = $4::text::jsonb
      where tenant_id = $1::uuid and command_id = $2`,
    [
      ...[tx.tenantId, commandId, JSON.stringify(answer)],
      JSON.stringify({ ...change.roles, settled }),
    ],
  );
}

/** Step 4: the command is done, and its answer is whole. `check` runs first in the transaction. */
export async function markDone(
  db: TenantDb,
  actor: Actor,
  change: IndustryChange,
  refused: readonly RefusedRole[],
  check: (tx: TenantWriteTx) => Promise<void>,
): Promise<void> {
  await writeRow(
    db,
    actor,
    'done',
    change.id,
    async (tx) => {
      await check(tx);
      const { answer } = await takeStep(tx, change.commandId, ['written']);
      if (!answer) throw new Error('a written change has no answer');
      await tx.query(
        `update tenant.industry_changes set state = 'done', answer = $3::text::jsonb
          where tenant_id = $1::uuid and command_id = $2`,
        [tx.tenantId, change.commandId, JSON.stringify({ ...answer, refused })],
      );
      return change;
    },
    () => ({ commandId: change.commandId, refused: refused.length }),
  );
}

/**
 * The command ends without its effect: refused while it is `planned` (`issues`), or, when it is
 * `written`, its layers were taken back before the roles were given. The same command then answers the
 * same (`refusalOf`). Answers false when another run of the command took it on from `from` first.
 */
export async function markUndone(
  db: TenantDb,
  actor: Actor,
  change: IndustryChange,
  from: 'planned' | 'written',
  reason: string,
  issues: readonly ValidationIssue[] = [],
): Promise<boolean> {
  try {
    await writeRow(
      db,
      actor,
      'undone',
      change.id,
      async (tx) => {
        const { answer } = await takeStep(tx, change.commandId, [from]);
        await tx.query(
          `update tenant.industry_changes
              set state = 'undone', reason = $3, answer = $4::text::jsonb
            where tenant_id = $1::uuid and command_id = $2`,
          [tx.tenantId, change.commandId, reason, JSON.stringify(answer ?? { issues })],
        );
        return change;
      },
      () => ({ commandId: change.commandId, reason }),
    );
    return true;
  } catch (error) {
    unlessTaken(error);
    return false;
  }
}

/** What the command was refused with, for a row that is `undone`. */
export function refusalOf(change: IndustryChange): Error {
  if (change.reason === 'forbidden') return new ForbiddenError();
  if (change.answer) return new InstallConflictError('rolled_back');
  return new ValidationError(change.issues);
}
