// K1, track TIMPC, the set-up of an import: the attack cases 53 to 58 of
// docs/design/part-40-settings.md section 6, written before the code they test (TIMPCS03;
// autobuild/SPEC.md Q40.524). They stand in `intake-setup-cases/`, a file for each procedure, and every
// one is titled with the number of section 6:
//
//   propose.ts   57, what is hidden from the person is not in the proposal; 58, hostile names
//   save.ts      57, the id of something hidden is an unknown id
//   ops.ts       53, roles; 54, who may not change the workspace; 55, a colleague's draft
//   settle.ts    56, what is not published is not settled
//
// Case 1 and the previews are asked of every procedure by `intake-cases/every-procedure.ts`.
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { sqlOf } from './intake-cases/support.ts';
import { cases as ops } from './intake-setup-cases/ops.ts';
import { cases as propose } from './intake-setup-cases/propose.ts';
import { cases as save } from './intake-setup-cases/save.ts';
import { cases as settle } from './intake-setup-cases/settle.ts';
import type { Cases, SetupWorld } from './intake-setup-cases/support.ts';
import { createWorld, leaksOf, seedIntake } from './world.ts';

/** The files whose procedures are built. The step that builds one puts its cases here. */
const BUILT: Cases[] = [propose, save, ops];
const ALL: Cases[] = [propose, save, ops, settle];

let world: SetupWorld;

beforeAll(async () => {
  const app = testApp();
  world = { app, w: await createWorld(app) };
}, 240_000);

describe("the world's set-up", () => {
  const setupsOf = (tenantId: string) =>
    sqlOf(
      tenantId,
      `select project_id::text as project, revision::text as revision, state, wishes, items, plan_version
         from tenant.intake_setup where tenant_id = $1::uuid`,
      [tenantId],
    );

  it("stands in every workspace: one row, of the owner's project, with the sentinel in its label", async () => {
    const { a, b } = world.w;
    for (const [mine, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const rows = await setupsOf(mine.ids.tenantId);
      const label = `${mine.sentinel} visit`;
      expect(rows).toMatchObject([
        {
          project: mine.ids.intakeProjectId,
          revision: mine.ids.intakeProjectId,
          state: 'proposed',
          wishes: { types: [{ label }] },
          items: [{ kind: 'type', label, choice: 'create' }],
          plan_version: 0,
        },
      ]);
      expect(leaksOf(rows, mine)).not.toEqual([]);
      expect(leaksOf(rows, other)).toEqual([]);
    }
  });

  it('comes back as it was when the project is seeded again', async () => {
    const { ids } = world.w.a;
    const was = await setupsOf(ids.tenantId);
    await sqlOf(
      ids.tenantId,
      `update tenant.intake_setup set state = 'settled', items = '[]' where tenant_id = $1::uuid`,
      [ids.tenantId],
    );
    expect(await setupsOf(ids.tenantId)).not.toEqual(was);
    await seedIntake(ids, ids);
    expect(await setupsOf(ids.tenantId)).toEqual(was);
  });
});

for (const cases of process.env.INTAKE_SETUP_CASES === 'all' ? ALL : BUILT) {
  describe('attack cases', () => cases(() => world));
}
