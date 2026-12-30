// Case 15 of docs/design/part-40-core.md section 6: an import does not tell its maker who has an
// account here. Two projects of one person are equal but for one e-mail address: a colleague's in the
// one, that of nobody in the other. Every answer up to the plan is the same but for the address itself,
// and none holds a colleague's name, id or any address the file does not hold. The column with the
// address fills a field that holds a user, the one place where a person would be looked up.
//
// Nothing resolves a person yet: `unknown_person` comes with the preview (track TIMPS), which adds
// what that code may tell.
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { seedTenant, signInAs, type TestSession } from '../../../src/testing.ts';
import { bytesOf, sha256Hex } from '../../files/support.ts';
import { type Answer, callAs } from '../api.ts';
import { PLAN } from '../world.ts';
import { type At, okOf, sqlOf, storeOf, TEST_MS } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'k1-intake-answers' };
const TABLE = 'Clients';

interface Workspace {
  tenantId: string;
  host: string;
  importer: TestSession;
  /** The address of a colleague, and one as long that is nobody's. */
  known: string;
  nobody: string;
  /** What no answer may hold: names, ids and addresses of the colleagues. */
  people: { names: string[]; ids: string[]; others: string[] };
}

function document(roleId: string): ConfigDoc {
  const typeId = newId();
  const en = (text: string) => ({ en: text });
  const field = (key: string, name: string, type: string) => ({
    id: newId(),
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, type, name: en(name), order: 10 },
  });
  const yes = { allow: true };
  const objects = [
    {
      id: typeId,
      kind: 'record_type',
      key: 'x_client',
      rev: 1,
      body: { name: en('Client'), pluralName: en('Clients'), storage: 'json' },
    },
    field('x_name', 'Name', 'text'),
    field('x_mail', 'Email', 'email'),
    field('x_owner', 'Owner', 'user'),
    {
      id: roleId,
      kind: 'role',
      key: 'x_importer',
      rev: 1,
      body: {
        name: en('Importer'),
        grants: {},
        rules: { [typeId]: { read: yes, create: yes, update: yes, delete: yes } },
      },
    },
  ];
  return { schemaVersion: 1, objects } as unknown as ConfigDoc;
}

async function makeWorkspace(): Promise<Workspace> {
  const tag = newId().replaceAll('-', '').slice(-10);
  const subdomain = `k1q${tag}`;
  const mail = (who: string) => `${who}.${tag}@example.test`;
  const [importer, known, third] = [mail('import'), mail('mona'), mail('third')];
  const { tenantId, host, users } = await seedTenant({
    subdomain,
    plan: PLAN,
    users: [importer, known, third],
  });
  const roleId = newId();
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: document(roleId),
  });
  await setUserRoles(db, actor, users[importer] as string, [roleId]);
  const names: string[] = [];
  await withConn('migrator', 'platform', async (c) => {
    for (const email of [known, third]) {
      names.push(`Person ${newId().slice(-12)}`);
      await c.query('update auth."user" set name = $2 where id = $1::uuid', [
        users[email],
        names.at(-1),
      ]);
    }
  });
  return {
    tenantId,
    host,
    importer: await signInAs(importer, host),
    known,
    nobody: mail('nemo'),
    people: { names, ids: [known, third].map((email) => users[email] as string), others: [third] },
  };
}

/** The import of one file whose second row has `address`; every answer on its way, by its call. */
async function answersFor(at: At, ws: Workspace, address: string): Promise<[string, Answer][]> {
  const said: [string, Answer][] = [];
  const ask = async <T>(path: string, input: object, what = path): Promise<T> => {
    const answer = await callAs(
      at().app,
      { host: ws.host, cookie: ws.importer.cookie },
      `intake.${path}`,
      input,
    );
    said.push([what, answer]);
    return okOf<T>(answer, what);
  };
  const { projectId } = await ask<{ projectId: string }>('projects.create', { name: 'Clients' });
  const bytes = bytesOf(
    `Name,Email,Owner\nAda,ada@example.org,free@example.org\nBo,${address},${address}\n`,
  );
  const { sourceId } = await ask<{ sourceId: string }>('files.start', {
    projectId,
    name: `${TABLE}.csv`,
    size: bytes.byteLength,
    sha256: sha256Hex(bytes),
  });
  const [file] = await sqlOf(
    ws.tenantId,
    'select file_id::text as id from tenant.intake_sources where id = $1::uuid',
    [sourceId],
  );
  await storeOf().write({
    tenantId: ws.tenantId,
    fileId: String(file?.id),
    contentType: 'text/csv',
    bytes,
  });
  await ask('files.complete', { projectId, sourceId });
  // The answers of the upload hold a link and a checksum of their own; the case is about the others.
  said.length = 0;

  const ran = async (path: string, input: object) => {
    const { runId } = await ask<{ runId: string }>(path, { projectId, ...input });
    await ask('runs.get', { projectId, runId }, `runs.get, waiting (${path})`);
    await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
    const run = await ask<{ state: string }>(
      'runs.get',
      { projectId, runId },
      `runs.get, at its end (${path})`,
    );
    expect(run.state, path).toBe('done');
  };
  await ran('collect.start', {});
  const table = { projectId, object: TABLE, rows: 20 };
  const { rows } = await ask<{ rows: string[][] }>('tables.get', table);
  expect(rows[1], 'the control: the address is in the table').toEqual(['Bo', address, address]);
  await ran('plan.propose', { expectedVersion: 0 });
  type Plan = { objects: { source: string; fields: { to: object; transform: object }[] }[] };
  const { plan } = await ask<{ plan: Plan }>('plan.get', { projectId });
  // The control: the owner of a client is a user, found by the address.
  expect(plan.objects[0]?.fields).toContainEqual(
    expect.objectContaining({
      to: { fieldKey: 'x_owner' },
      transform: { kind: 'user', by: 'email' },
    }),
  );
  await ask('plan.save', { projectId, expectedVersion: 1, plan });
  await ask(
    'plan.propose',
    { projectId, expectedVersion: 2, goOn: true, useAi: true },
    'plan.propose, one turn',
  );
  // One that is refused, and the plan as it stands then.
  const wrong = structuredClone(plan);
  Object.assign(wrong.objects[0]?.fields[0] ?? {}, { to: { fieldKey: 'x_nothing' } });
  const refused = await callAs(
    at().app,
    { host: ws.host, cookie: ws.importer.cookie },
    'intake.plan.save',
    { projectId, expectedVersion: 2, plan: wrong },
  );
  expect(refused.status).toBe(422);
  said.push(['plan.save, refused', refused]);
  await ask('plan.get', { projectId }, 'plan.get, saved');
  return said;
}

/**
 * An answer with `address` named alike, and with the ids and times that differ between any two
 * projects named by the order they come in.
 */
function comparable(answers: [string, Answer][], address: string): [string, unknown][] {
  const ids = new Map<string, string>();
  const named = (text: string): string =>
    text
      .replaceAll(address, '<the address>')
      .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => {
        if (!ids.has(id)) ids.set(id, `<id ${ids.size}>`);
        return ids.get(id) as string;
      })
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<a time>');
  return answers.map(([what, answer]) => [
    what,
    JSON.parse(
      named(JSON.stringify(answer, (key, value) => (key === 'requestId' ? undefined : value))),
    ),
  ]);
}

export function cases(at: At): void {
  beforeAll(() => {
    resetJobs();
    registerServerJobs();
  });
  afterAll(async () => {
    await closeJobsHarness();
    resetJobs();
  }, 30_000);

  it(
    'TIMPS1 case 15: a file with the address of a colleague is answered as one with that of nobody',
    async () => {
      const ws = await makeWorkspace();
      const known = await answersFor(at, ws, ws.known);
      const nobody = await answersFor(at, ws, ws.nobody);
      expect(known.map(([what]) => what)).toEqual([
        'collect.start',
        'runs.get, waiting (collect.start)',
        'runs.get, at its end (collect.start)',
        'tables.get',
        'plan.propose',
        'runs.get, waiting (plan.propose)',
        'runs.get, at its end (plan.propose)',
        'plan.get',
        'plan.save',
        'plan.propose, one turn',
        'plan.save, refused',
        'plan.get, saved',
      ]);
      expect(comparable(known, ws.known)).toEqual(comparable(nobody, ws.nobody));
      const { names, ids, others } = ws.people;
      for (const [answers, foreign] of [
        [known, ws.nobody],
        [nobody, ws.known],
      ] as const) {
        for (const [what, answer] of answers) {
          const text = JSON.stringify(answer);
          for (const person of [...names, ...ids, ...others, foreign])
            expect(text, what).not.toContain(person);
        }
      }
    },
    TEST_MS,
  );
}
