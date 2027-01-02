// The two kinds of staff task that only tests know (T12HS07a), `test.read` and `test.write`. Their input
// is `{ tenantId, word?, hold? }`. The work says as which role and in which process it ran; the write
// leaves an entry `test.staff_write` in the tenant's log. A test may put itself in its place (`act`).
import { commitChange, getTenantDb } from '@erp/db';
import {
  registerStaffTaskKind,
  type StaffTaskAnswer,
  type StaffTaskContext,
} from '../../../src/staff-tasks/kinds.ts';

export interface TestInput {
  tenantId: string;
  word?: string;
}
export interface TestOutput {
  role: string;
  pid: number;
  word?: string;
}
type Run = (input: TestInput, context: StaffTaskContext) => Promise<StaffTaskAnswer<unknown>>;

/** Whose tenant an input is; default what it says. */
export const act: { read?: Run; write?: Run; tenantOf?: (input: TestInput) => string | null } = {};
/** Every run in this process, in order. */
export const runs: { kind: 'read' | 'write'; taskId: string; role: string }[] = [];

export const roleIn = async (tenantId: string): Promise<string> => {
  const [row] = await getTenantDb(tenantId).read((tx) =>
    tx.query<{ role: string }>('select current_user::text as role'),
  );
  return String(row?.role);
};

/** The change of `test.write` in the tenant. */
export const change = (input: TestInput, context: StaffTaskContext): Promise<unknown> =>
  commitChange(getTenantDb(input.tenantId), {
    actor: { userId: null, staffId: context.staffId, requestId: context.requestId },
    action: 'test.staff_write',
    object: { kind: 'tenant', id: input.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [{ topic: 'test.staff_write', payload: {} }],
  });

const answer = async (input: TestInput): Promise<StaffTaskAnswer<TestOutput>> => ({
  output: {
    role: await roleIn(input.tenantId),
    pid: process.pid,
    ...(input.word ? { word: input.word } : {}),
  },
});

const tenantOf = (input: TestInput) => (act.tenantOf ? act.tenantOf(input) : input.tenantId);

/** Both kinds; call it once in each process. */
export function registerTestKinds(): void {
  registerStaffTaskKind<TestInput, unknown>({
    name: 'test.read',
    permission: 'tenants.read',
    access: 'storage_read',
    mode: 'read',
    tenantOf,
    async run(input, context) {
      runs.push({ kind: 'read', taskId: context.taskId, role: await roleIn(input.tenantId) });
      return act.read ? act.read(input, context) : answer(input);
    },
  });
  registerStaffTaskKind<TestInput, unknown>({
    name: 'test.write',
    permission: 'tenants.write',
    access: 'totals_write',
    mode: 'write',
    tenantOf,
    async run(input, context) {
      runs.push({ kind: 'write', taskId: context.taskId, role: await roleIn(input.tenantId) });
      if (act.write) return act.write(input, context);
      await change(input, context);
      return {
        ...(await answer(input)),
        audit: { target: `tenant:${input.tenantId}`, detail: { note: 'by the kind' } },
      };
    },
  });
}
