// `intake.setup.*` in a support session (TIMPCS08; docs/design/part-40-settings.md section 6): a member of
// staff in a person's name has that person's rights and no others, and every change says who it was.
import { AUDIT_LOG_SOURCE } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { supportSession } from '../device/support.ts';
import {
  bytesOf,
  call,
  type Person,
  unchangedBy,
  validCall,
} from '../isolation/intake-setup-cases/support.ts';
import type { Workspace } from '../procedures/support.ts';
import {
  crmPlace,
  type Here,
  LOOK,
  OLD_SYSTEM,
  projectWith,
  setUp,
  takeBack,
  type View,
  wireOf,
} from './setup-client.ts';
import { sql } from './support.ts';

afterAll(() => closeConnections());

const TEST_MS = 120_000;

/** The person, with a member of staff at the screen. */
async function asSupport(place: Here, who: Person): Promise<Person> {
  const { tenantId } = place.home;
  const at = { host: place.host, tenantId } as Workspace;
  const { cookie } = await supportSession(place.app, who.userId, at);
  const session = { ...who.session, cookie };
  const me = await call(place, { ...who, session }, 'me.get', {});
  expect((me.data as { support: unknown }).support, 'a support session').not.toBeNull();
  return { ...who, session };
}

const entriesOf = (place: Here, projectId: string) =>
  sql<{ action: string; person: string; staff: string | null; detail: object }>(
    { tenantId: place.home.tenantId },
    `select a.action, a.actor_user_id::text as person, a.actor_staff_id::text as staff, a.detail
       from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action like 'intake.setup.%' and a.object_id = $2
      order by a.at, a.id`,
    [projectId],
  );

describe('a support session', () => {
  it(
    'goes the whole way there and back as the person, and each change names the member of staff',
    async () => {
      const place = await crmPlace();
      const { owner } = place.people;
      const projectId = await projectWith(place, owner, OLD_SYSTEM);
      const staff = await asSupport(place, owner);
      const { send, trace } = wireOf(place, staff);
      const asks = { plan: () => OLD_SYSTEM.plan, look: () => LOOK };
      expect(await setUp(send, projectId, asks)).toMatchObject({ state: 'settled' });
      expect(await takeBack(send, projectId)).toEqual({ state: 'back' });
      const paths = ['get', 'propose', 'save', 'ops', 'settle', 'revert'];
      expect(trace).toEqual(expect.arrayContaining(paths.map((name) => `intake.setup.${name}`)));

      const entries = await entriesOf(place, projectId);
      expect(entries.map(({ action }) => action)).toEqual(
        ['propose', 'save', 'settle', 'revert'].map((name) => `intake.setup.${name}`),
      );
      const [first] = entries;
      expect(first?.staff).toEqual(expect.any(String));
      for (const { person, staff: by } of entries) {
        expect([person, by]).toEqual([owner.userId, first?.staff]);
      }
      // Who it was stands in the entry's own columns; of the customer's file it says no more than ever.
      expect(JSON.stringify(entries)).not.toMatch(/harbour|boiler|product|quote|signed|x_/i);

      // The control: the person's own change names nobody else.
      const { planVersion } = await validCall<View>(place, owner, 'intake.setup.get', {
        projectId,
      });
      await validCall(place, owner, 'intake.setup.propose', { projectId, planVersion });
      expect((await entriesOf(place, projectId)).at(-1)).toMatchObject({ staff: null });
    },
    TEST_MS,
  );

  it(
    "in the name of a colleague it is told of the person's set-up what an unknown one is told",
    async () => {
      const place = await crmPlace();
      const { owner, colleague } = place.people;
      const projectId = await projectWith(place, owner, OLD_SYSTEM);
      const own = await validCall<{ planVersion: number }>(place, owner, 'intake.plan.save', {
        projectId,
        expectedVersion: 0,
        plan: OLD_SYSTEM.plan,
      });
      const { planVersion } = own;
      const { revision } = await validCall<View>(place, owner, 'intake.setup.propose', {
        projectId,
        planVersion,
      });
      const staff = await asSupport(place, colleague);
      const inputs: [string, object][] = [
        ['get', {}],
        ['propose', { planVersion }],
        ['save', { expectedRevision: revision, choices: [], look: LOOK }],
        ...['ops', 'settle', 'revert'].map((name): [string, object] => [
          name,
          { expectedRevision: revision },
        ]),
      ];
      const unknown = '00000000-0000-7000-8000-00000000000a';
      await unchangedBy(place, 'support in the name of a colleague', async () => {
        for (const [name, input] of inputs) {
          const ask = (id: string) =>
            call(place, staff, `intake.setup.${name}`, { projectId: id, ...input });
          const answer = await ask(projectId);
          expect([name, answer.status], JSON.stringify(answer.data)).toEqual([name, 404]);
          expect(bytesOf(answer), name).toBe(bytesOf(await ask(unknown)));
        }
      });
    },
    TEST_MS,
  );
});
