// Track T13D, step T13DS01 (Q13.35, Q13.36): the two tables and the feature key are where every
// registry needs them. Plain node; the behaviour is proven by the step's tests, K1 and K4.
import { finish, has, needs, ok, read } from './t13d-lib.mjs';

const MIG = 'packages/db/migrations/tenant/1320_ai_conversations.sql';
ok(has(MIG), `${MIG} is missing`);
if (has(MIG)) {
  const sql = read(MIG)
    .toLowerCase()
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .replace(/\(\s*/g, '(')
    .replace(/\s*\)/g, ')')
    .replace(/\s*,\s*/g, ', ');
  needs(MIG, sql, [
    'create table tenant.ai_conversations',
    'create table tenant.ai_messages',
    "tenant_fn.protect('tenant.ai_conversations')",
    "tenant_fn.protect('tenant.ai_messages')",
    'on delete cascade',
    'access_digest',
    'expires_at',
    'grounds_overflow',
    "'access_changed'",
    "'user', 'assistant'",
    "'done', 'step_limit', 'declined'",
  ]);
  ok(/primary key \(tenant_id, id\)/.test(sql), `${MIG}: ai_conversations needs primary key (tenant_id, id)`);
  ok(/primary key \(tenant_id, conversation_id, seq\)/.test(sql), `${MIG}: ai_messages needs primary key (tenant_id, conversation_id, seq)`);
  ok(/unique \(tenant_id, id\)/.test(sql), `${MIG}: ai_messages needs unique (tenant_id, id)`);
}
const tables = read('packages/db/src/tenant-tables.ts');
ok(/^\s*ai_conversations: \{ restore: '[a-z]+' /m.test(tables), 'TENANT_TABLES has no entry for ai_conversations');
ok(/^\s*ai_messages: \{ restore: '[a-z]+' /m.test(tables), 'TENANT_TABLES has no entry for ai_messages');
const rows = read('packages/db/test/tenant-rows.ts');
ok(/^\s*ai_conversations: /m.test(rows), 'packages/db/test/tenant-rows.ts has no row factory for ai_conversations');
ok(/^\s*ai_messages: /m.test(rows), 'packages/db/test/tenant-rows.ts has no row factory for ai_messages');
const grants = read('packages/db/test/client-role.extras.json');
needs('packages/db/test/client-role.extras.json', grants, [
  'SELECT, INSERT, UPDATE, DELETE on tenant.ai_conversations',
  'SELECT, INSERT, UPDATE, DELETE on tenant.ai_messages',
]);
const schema = read('packages/db/src/schema/tenant.ts');
needs('packages/db/src/schema/tenant.ts', schema, ["'ai_conversations'", "'ai_messages'"]);
const features = read('packages/config/src/features.ts');
const entry = features.match(/key: 'ai\.history',\s*description:\s*([\s\S]*?)\n\s*\}/);
ok(Boolean(entry), "packages/config/src/features.ts has no key 'ai.history'");
if (entry) needs("the description of 'ai.history'", entry[1], ['90 days', 'ai.chat', 'off unless granted']);
for (const f of ['packages/server/src/testing.ts', 'packages/server/test/billing/support.ts']) {
  ok(read(f).includes("'ai.history'"), `${f} does not keep 'ai.history' out of the test plans (as 'ai.route_eu')`);
}
const contractTest = read('packages/api-contract/test/contract.test.ts');
ok(/'ai\.route_eu',\s*'ai\.history'/.test(contractTest), "packages/api-contract/test/contract.test.ts does not list 'ai.history' after 'ai.route_eu' in the FEATURES keys");
finish('t13d s01');
