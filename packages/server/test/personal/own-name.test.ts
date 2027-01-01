// A member is asked for their own name once (TUI04; docs/DECISIONS.md, "KEEPER own name"):
// `askName` of `me.get`, `me.setName` and `me.nameLater`, through the real procedures. Nobody names
// another person, names anybody twice, or answers for a member (a preview, a support session).
import { AUDIT_LOG_SOURCE, getTenantDb } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type TestApp, testApp } from '../../src/testing.ts';
import { sql } from '../auth/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { createPersonalWorld, type Person, type PersonalWorld, PREVIEWS } from './support.ts';

afterAll(removeSupportStaff);

let w: PersonalWorld;
/** The real procedures: the world's own app has a probe in the place of `me.get`. */
let app: TestApp;
beforeAll(async () => {
  w = await createPersonalWorld();
  app = testApp();
}, 240_000);

const nameOf = async (who: Person): Promise<unknown> =>
  (await sql('select name from auth."user" where id = $1::uuid', [who.userId]))[0]?.name;
const rename = (who: Person, name: string) =>
  sql('update auth."user" set name = $2 where id = $1::uuid', [who.userId, name]);

type Headers = Readonly<Record<string, string>>;
async function call(who: Person, procedure: string, input?: unknown, headers: Headers = {}) {
  const res = await app.fetch(
    new Request(`https://${who.host}/api/rpc/${procedure.replaceAll('.', '/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${who.host}`,
        'content-type': 'application/json',
        cookie: who.cookie,
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const { json } = JSON.parse(await res.text()) as { json?: unknown };
  return { status: res.status, data: json as Record<string, unknown> };
}
/** What `me.get` says of asking, and the name it gives. */
async function asked(who: Person, headers?: Headers) {
  const { status, data } = await call(who, 'me.get', undefined, headers);
  expect(status, JSON.stringify(data)).toBe(200);
  return [data.askName, (data.user as { name: string }).name];
}
/** What the log of the workspace holds of these changes by `who`. */
const logged = (who: Person) =>
  getTenantDb(who.tenantId).read((tx) =>
    tx.query<{ action: string; object_id: string; detail: unknown }>(
      `select action, object_id, detail from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and actor_user_id = $2::uuid
          and action in ('member.name', 'personal.changed') order by at, id`,
      [who.tenantId, who.userId],
    ),
  );

describe('a member’s own name', () => {
  it('asks a member without a name; the name is set once and the log says so without the name', async () => {
    await rename(w.owner, 'Somebody');
    expect(await asked(w.owner)).toEqual([undefined, 'Somebody']);
    // A name nobody sees is none.
    await rename(w.owner, '\u200b ');
    expect(await asked(w.owner)).toEqual([true, '\u200b ']);

    for (const [name, code] of [
      ['', 'required'],
      ['\u202e', 'required'],
      ['Ana\u202e', 'characters'],
      ['x'.repeat(81), 'too_long'],
      ['ana@example.test', 'address'],
    ]) {
      const refused = await call(w.owner, 'me.setName', { name });
      expect([refused.status, refused.data.data]).toEqual([
        422,
        { issues: [expect.objectContaining({ path: 'name', code })] },
      ]);
    }
    expect(await logged(w.owner)).toEqual([]);

    const set = await call(w.owner, 'me.setName', { name: '  Ana   Lopez ' });
    expect([set.status, set.data]).toEqual([200, { ok: true }]);
    expect(await asked(w.owner)).toEqual([undefined, 'Ana Lopez']);

    const again = await call(w.owner, 'me.setName', { name: 'Bea' });
    expect([again.status, again.data.code, again.data.data]).toEqual([
      409,
      'CONFLICT',
      { reason: 'named' },
    ]);
    expect(await nameOf(w.owner)).toBe('Ana Lopez');
    expect(await logged(w.owner)).toEqual([
      { action: 'member.name', object_id: w.owner.userId, detail: {} },
    ]);
  });

  it('of several calls at once one sets the name, and one row of the log says it', async () => {
    await rename(w.colleague, '');
    const names = ['C1', 'C2', 'C3', 'C4'];
    const answers = await Promise.all(
      names.map((name) => call(w.colleague, 'me.setName', { name })),
    );
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409, 409, 409]);
    expect(await nameOf(w.colleague)).toBe(names[answers.findIndex((a) => a.status === 200)]);
    expect(await logged(w.colleague)).toHaveLength(1);
  });

  it('an id in the input names nobody else', async () => {
    await rename(w.stranger, '');
    await rename(w.colleague, '');
    const input = { name: 'Dee', userId: w.colleague.userId, id: w.colleague.userId };
    expect((await call(w.stranger, 'me.setName', input)).status).toBe(200);
    expect([await nameOf(w.stranger), await nameOf(w.colleague)]).toEqual(['Dee', '']);
  });

  it('"Later" ends the asking for that member alone, and is not in what the company reads', async () => {
    await rename(w.stranger, '');
    await rename(w.colleague, '');
    expect(await asked(w.stranger)).toEqual([true, '']);
    for (let i = 0; i < 2; i += 1) {
      const later = await call(w.stranger, 'me.nameLater');
      expect([later.status, later.data]).toEqual([200, { ok: true }]);
    }
    expect(await asked(w.stranger)).toEqual([undefined, '']);
    expect(await asked(w.colleague)).toEqual([true, '']);
    const rows = (await logged(w.stranger)).filter((row) => row.action !== 'member.name');
    expect(rows).toEqual(
      Array(2).fill({ action: 'personal.changed', object_id: w.stranger.userId, detail: {} }),
    );
    // The name can still be given.
    expect((await call(w.stranger, 'me.setName', { name: 'Eve' })).status).toBe(200);
  });

  it('a preview and a support session are not asked and answer nothing', async () => {
    await rename(w.owner, '');
    const before = await logged(w.owner);
    const as: [string, Person, Headers][] = [
      ['support', w.support, {}],
      ...Object.entries(PREVIEWS).map(([k, h]): [string, Person, Headers] => [k, w.owner, h]),
    ];
    for (const [name, who, headers] of as) {
      expect((await asked(who, headers))[0], name).toBeUndefined();
      for (const [procedure, input] of [
        ['me.setName', { name: 'Fay' }],
        ['me.nameLater', undefined],
      ] as const) {
        const answer = await call(who, procedure, input, headers);
        expect([answer.status, answer.data.code], `${name} ${procedure}`).toEqual([
          403,
          'FORBIDDEN',
        ]);
      }
    }
    expect(await nameOf(w.owner)).toBe('');
    expect(await logged(w.owner)).toEqual(before);
    expect(await asked(w.owner)).toEqual([true, '']);
  });

  it('without a session nothing is answered', async () => {
    const nobody = { ...w.owner, cookie: '' };
    for (const procedure of ['me.setName', 'me.nameLater']) {
      expect((await call(nobody, procedure, { name: 'Gil' })).status).toBe(401);
    }
  });
});
