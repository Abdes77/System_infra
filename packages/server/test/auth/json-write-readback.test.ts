// What the sign-in writes store through `$n::jsonb` (adapter-functions.ts, signup-code.ts), read
// back byte for byte. They pass objects, so the shared JSON encoding of the platform pool
// (packages/db/src/json-types.ts) must store what the driver's own encoding stored: these texts
// were taken with the pool as it was before and hold on both.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { BetterAuthOptions } from 'better-auth';
import { organization, twoFactor } from 'better-auth/plugins';
import { describe, expect, it } from 'vitest';
import { functionAdapter } from '../../src/auth/adapter-functions.ts';
import { checkSignupCode, sendSignupCode } from '../../src/auth/index.ts';
import { sql } from './support.ts';

const RUN = newId().slice(-12);
const T0 = new Date('2031-02-03T04:05:06.789Z');
const T1 = new Date('2032-02-03T04:05:06.789Z');
// Texts that are JSON themselves, and what an encoder must escape: each stays the text it is.
const HOSTILE = '{"a":1} "q" \\ \n é ☃ \u2028 null';

const adapter = () =>
  functionAdapter(authDb('client'))({
    plugins: [organization(), twoFactor()],
  } as unknown as BetterAuthOptions);

/** The whole row of `auth.<table>` as one text, its random ids named. */
async function stored(table: string, id: string, names: Record<string, string>): Promise<string> {
  const [row] = await sql(
    `select row_to_json(x)::text as t from auth."${table}" x where id = $1::uuid`,
    [id],
  );
  let text = String(row?.t);
  for (const [name, value] of Object.entries(names)) text = text.replaceAll(value, name);
  return text;
}

const newUser = async () => {
  const id = newId();
  const email = `json.${id.slice(-12)}@example.test`;
  await adapter().create({
    model: 'user',
    data: {
      id,
      name: HOSTILE,
      email,
      emailVerified: true,
      image: 'null',
      createdAt: T0,
      updatedAt: T0,
    },
    forceAllowId: true,
  });
  return { id, email };
};

describe('the sign-in writes store the same bytes', () => {
  it('sends an object as JSON.stringify writes it', async () => {
    const value = { a: HOSTILE, b: null, c: [1, 'x', { d: true }], e: 1.5 };
    const [row] = await authDb('client').query<{ sent: string }>('select $1::json::text as sent', [
      value,
    ]);
    expect(row?.sent).toBe(JSON.stringify(value));
  });

  it('user: insert and update', async () => {
    const { id, email } = await newUser();
    expect(await stored('user', id, { ID: id, MAIL: email })).toMatchInlineSnapshot(
      `"{"id":"ID","name":"{\\"a\\":1} \\"q\\" \\\\ \\n é ☃   null","email":"MAIL","email_verified":true,"image":"null","created_at":"2031-02-03T04:05:06.789+00:00","updated_at":"2031-02-03T04:05:06.789+00:00","stripe_customer_id":null,"two_factor_enabled":false}"`,
    );
    await adapter().update({
      model: 'user',
      where: [{ field: 'id', value: id }],
      update: { name: '"abc"', image: null, updatedAt: T1 },
    });
    expect(await stored('user', id, { ID: id, MAIL: email })).toMatchInlineSnapshot(
      `"{"id":"ID","name":"\\"abc\\"","email":"MAIL","email_verified":true,"image":null,"created_at":"2031-02-03T04:05:06.789+00:00","updated_at":"2032-02-03T04:05:06.789+00:00","stripe_customer_id":null,"two_factor_enabled":false}"`,
    );
  });

  it('verification: insert and update', async () => {
    const id = newId();
    const names = { ID: id, KEY: `json:${RUN}` };
    await adapter().create({
      model: 'verification',
      data: {
        id,
        identifier: names.KEY,
        value: '{"email":"a","n":0}',
        expiresAt: T0,
        createdAt: T0,
        updatedAt: T0,
      },
      forceAllowId: true,
    });
    expect(await stored('verification', id, names)).toMatchInlineSnapshot(
      `"{"id":"ID","identifier":"KEY","value":"{\\"email\\":\\"a\\",\\"n\\":0}","expires_at":"2031-02-03T04:05:06.789+00:00","created_at":"2031-02-03T04:05:06.789+00:00","updated_at":"2031-02-03T04:05:06.789+00:00"}"`,
    );
    await adapter().update({
      model: 'verification',
      where: [{ field: 'id', value: id }],
      update: { value: HOSTILE, updatedAt: T1 },
    });
    expect(await stored('verification', id, names)).toMatchInlineSnapshot(
      `"{"id":"ID","identifier":"KEY","value":"{\\"a\\":1} \\"q\\" \\\\ \\n é ☃   null","expires_at":"2031-02-03T04:05:06.789+00:00","created_at":"2031-02-03T04:05:06.789+00:00","updated_at":"2032-02-03T04:05:06.789+00:00"}"`,
    );
  });

  it('invitation: the update that answers one value', async () => {
    const user = await newUser();
    const [org, id] = [newId(), newId()];
    await sql(
      `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'json', $2, now())`,
      [org, `json-${org.slice(-12)}`],
    );
    const names = { ID: id, ORG: org, USER: user.id };
    await adapter().create({
      model: 'invitation',
      data: {
        id,
        organizationId: org,
        email: 'json.invited@example.test',
        role: 'member',
        status: 'pending',
        expiresAt: T1,
        createdAt: T0,
        inviterId: user.id,
      },
      forceAllowId: true,
    });
    expect(await stored('invitation', id, names)).toMatchInlineSnapshot(
      `"{"id":"ID","organization_id":"ORG","email":"json.invited@example.test","role":"member","status":"pending","expires_at":"2032-02-03T04:05:06.789+00:00","created_at":"2031-02-03T04:05:06.789+00:00","inviter_id":"USER"}"`,
    );
    await adapter().update({
      model: 'invitation',
      where: [{ field: 'id', value: id }],
      update: { status: 'canceled' },
    });
    expect(await stored('invitation', id, names)).toMatchInlineSnapshot(
      `"{"id":"ID","organization_id":"ORG","email":"json.invited@example.test","role":"member","status":"canceled","expires_at":"2032-02-03T04:05:06.789+00:00","created_at":"2031-02-03T04:05:06.789+00:00","inviter_id":"USER"}"`,
    );
  });

  it('two_factor: the counted update with its three objects', async () => {
    const user = await newUser();
    const id = newId();
    const names = { ID: id, USER: user.id };
    await adapter().create({
      model: 'twoFactor',
      data: { id, userId: user.id, secret: HOSTILE, backupCodes: '["a","b"]', verified: true },
      forceAllowId: true,
    });
    expect(await stored('two_factor', id, names)).toMatchInlineSnapshot(
      `"{"id":"ID","user_id":"USER","secret":"{\\"a\\":1} \\"q\\" \\\\ \\n é ☃   null","backup_codes":"[\\"a\\",\\"b\\"]","verified":true,"failed_verification_count":0,"locked_until":null}"`,
    );
    await adapter().incrementOne({
      model: 'twoFactor',
      where: [
        { field: 'id', value: id },
        { field: 'backupCodes', value: '["a","b"]' },
      ],
      increment: { failedVerificationCount: 1 },
      set: { backupCodes: '["b"]' },
    });
    expect(await stored('two_factor', id, names)).toMatchInlineSnapshot(
      `"{"id":"ID","user_id":"USER","secret":"{\\"a\\":1} \\"q\\" \\\\ \\n é ☃   null","backup_codes":"[\\"b\\"]","verified":true,"failed_verification_count":1,"locked_until":null}"`,
    );
  });

  it('the signup code: its row and the count of a wrong guess', async () => {
    const signupId = newId();
    let code = '';
    await sendSignupCode(signupId, `json.${RUN}@example.test`, {
      sendCode: async (_email, c) => {
        code = c;
      },
      now: () => T0.getTime(),
    });
    const read = async () => {
      const rows = await sql(
        `select value, expires_at::text as expires_at from auth.verification
          where identifier = 'signup-code:' || $1`,
        [signupId],
      );
      return rows.map(
        (r) => `${String(r.value).replace(/^[0-9a-f]{64}:/, 'HASH:')} ${r.expires_at}`,
      );
    };
    expect(await read()).toMatchInlineSnapshot(`
      [
        "HASH:0 2031-02-03 04:15:06.789+00",
      ]
    `);
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    expect(await checkSignupCode(signupId, wrong, { now: () => T0.getTime() })).toBe('wrong');
    expect(await read()).toMatchInlineSnapshot(`
      [
        "HASH:1 2031-02-03 04:15:06.789+00",
      ]
    `);
  });
});
