// One way to change tenant data (docs/contracts/tenancy.md §5.1): `commitChange` is the only
// export of @erp/db that leads to a writable tenant transaction for a caller's code; beside it the
// outbox-only transactions (`markEventDone`, `settleEvents`, `failEvent`) run fixed statements, as
// does `insertBeacon`, which adds page views of websites to one working table,
// and `writeEvent`, `writeAuditEntry`, `writePointer` and `recordEventDone` only add statements to a transaction
// the caller already holds. The test lists what the package exports and scans its source, so a
// new export or a second place that opens a transaction fails.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { TenantDb } from '../../src/contract.ts';
import * as idModule from '../../src/id.ts';
import * as entry from '../../src/index.ts';
import * as queueModule from '../../src/queue.ts';
import * as queueFigures from '../../src/queue-figures.ts';
import * as snapshotFake from '../../src/snapshot-fake.ts';
import * as storageModule from '../../src/storage.ts';
import * as tenantDb from '../../src/tenant-db.ts';
import * as testing from '../../src/testing.ts';
import { closeConnections } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  testing.useTestLogFlag(null);
});

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const PACKAGE = fileURLToPath(new URL('../../package.json', import.meta.url));
const source = (file: string) => readFileSync(join(SRC, file), 'utf8');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) =>
  f.endsWith('.ts'),
);
// Code that opens a transaction or reaches the connection pools directly, also through the pool
// seams of tenant-db.ts (track TS6A: `openTenantPool`, `tenantPool` and `tenantStatement`, one
// statement on a role's pool outside any tenant transaction and so without `hosting.enter`; T12HS03:
// `tenantReachPool`, `reachStatement` and `reachTransaction`, the same on the pool a database is
// reached by): a file that reaches a pool through them stays on the list below.
const opensTransactions =
  /\.begin\(|\.unsafe\(|\bpostgres\(|\.reserve\(|\b(?:openTenantPool|tenantPool|tenantReachPool|tenantStatement|reachStatement|reachTransaction)\(/;

// Every function the entry point exports today.
const ENTRY_FUNCTIONS = [
  // TS7BS02 (part 31, 2.15): pure readings of `REGIONS` and `APP_REGION`; no database.
  'appRegion',
  'appRegionProblem',
  // TS10AS06 (part 33, 2.2): the generated-migrations phase of `pnpm db:migrate`. It connects
  // only with the migrator's URLs (which no app holds) and writes DDL, ledger and move states;
  // no tenant data and no handle leaves it.
  'applyGeneratedMigrations',
  'assertSafeDbRole',
  // T12GS03b (design part 12, 2.28): pure checks and builders of the audit log reader (a date
  // filter, the statement of a page); they reach no database.
  'auditDateOf',
  // T12IS01 (design part-12-t12i, 2): `auditLineText`, `auditRowsAfter` and `auditRowsByIds` are one
  // fixed select each in the given transaction, of its tenant's audit rows (or of the lines given
  // to it); they open nothing.
  'auditLineText',
  'auditListQuery',
  // T11FS02 (part 11, 2.16): one fixed select of the given transaction's tenant on audit_log_v2;
  // opens nothing.
  'auditPartRows',
  // TBLK2S03 (part 60, 4.2): the same names by the rows of a page: one fixed read more of the given
  // transaction's tenant (audit log); opens nothing.
  'auditRowStaffNames',
  'auditRowsAfter',
  'auditRowsByIds',
  // T12GS03b: one fixed read of the given transaction's tenant (audit log and staff access);
  // opens nothing.
  'auditStaffNames',
  'authDb',
  // T06AS03 (part 6, 2.2): raises a tenant's feed epoch through one commitChange as the migrator.
  'bumpFeedEpoch',
  // T12IS01: `chainHash`, `detailHash`, `metaHash` and `newSalt` are pure functions of node:crypto;
  // they reach no database.
  'chainHash',
  // TS10AS05 (part 33, 2.6): a pure parse of rendered SQL against the renderer's templates; it
  // runs nothing and reaches no database.
  'checkRenderedSql',
  // The repeat-safe helper (T03S05): two add fixed statements to a given transaction, the sweep
  // writes only through commitChange.
  'claimCommand',
  // TRST1S03 (part 38, 4.3): ends the read-only pools of one snapshot override; opens nothing.
  'closeSnapshot',
  // Chain F, repairs 22 (part 11, 2.10): the owner function `tenant_fn.close_tenant_writes`, as the
  // role of the database's reach: the mark that ends every write of one tenant; it hands out no row and no handle.
  'closeTenantToChanges',
  // Step S4 of chain-f-lifecycle-1: the same mark, undone when the caller's question, asked in the same
  // transaction after it was set read only, says so.
  'closeTenantUnless',
  'commitChange',
  'completeCommand',
  // T12HS06: the platform's time, and a tenant's published version as a report of it: one fixed
  // read on the connection the caller gives, and a pure mapping.
  'configStateMoment',
  'configStateOf',
  // T06AS03: the ids of the tenant databases of the environment; it reaches no database.
  'configuredDatabaseIds',
  // TUP1S11 (TUP5-F6): one fixed update of the one row of `personal_users` of the given user, for the
  // tenant of the given transaction, which takes the note `gone_since` off; opens nothing.
  'countLeavingAnew',
  // TS6AS03 (part 30, 2.2): pure functions of sealed database credentials (key ring, AES-256-GCM
  // with node:crypto, the additional data); they reach no database.
  'credentialAad',
  'currentDbRole',
  'currentTenantStorage',
  // TS6CS07 (part 30, 2.12): one fixed read (`pg_database_size`) on the admin pool of one tenant
  // database, for no tenant and outside any transaction.
  'databaseSizeBytes',
  // T12HS03: `datedPartsStatus` once per tenant database, a refused one named with its reason.
  'datedPartsByDatabase',
  // T11AS08: the ids of all tenant databases (`staffDatabaseIds`), or of the environment's; opens
  // no tenant database.
  'datedPartsDatabaseIds',
  // T11AS08: a pure reading of the rows of `datedPartsStatus` (ends, estimates, warnings).
  'datedPartsReport',
  // T11AS02a (part 11, 4.1): one fixed read-only definer call on the admin pool, no transaction.
  'datedPartsStatus',
  // T12GS03b: a pure reading of an opaque cursor of the audit log reader.
  'decodeAuditCursor',
  // TS6AS03: the strict base64 decoder of the key rings; pure.
  'decodeBase64Strict',
  'detailHash',
  // T06AS03 (part 6, 2.4): one fixed call of `feed.expire()` on a tenant database's client pool.
  'expireFeed',
  'failEvent',
  // TS10AS04 (part 33): pure derivations of names and a hash from ids and a plan; no database.
  'fieldColumn',
  // TWS1S08b: the names, never the values, of the database addresses in the environment that a
  // process of the client's role has no use for; no database.
  'foreignDbUrls',
  'generatedTableName',
  'getTenantDb',
  // TUP5S09 (Q47.14): a constant condition as text, for the readers of the log that leave out what
  // members made for themselves; it reaches no database.
  'hiddenFromTenant',
  // T06CS11a (KL1): the count of hostname changes of this process and its increment, numbers in
  // memory only, for the hostname cache of the request path; they reach no database.
  // TS6BS14d: a pure look at a text for the `user:password@` of a URL.
  'holdsCredentials',
  'hostChanges',
  // TWS3S02 (Q45.305, tenancy.md 5.1): page views of websites, one constant insert into
  // `tenant.site_beacons` in a transaction of its own, without audit row and event; it takes rows
  // and answers a number: no callback, and no transaction handed out.
  'insertBeacon',
  // TS7AS08 (part 31, 2.10): a pure check of an error the driver raised (a refused or lost
  // connection, not one inside a started transaction); it reaches no database.
  'isDbUnavailable',
  // TS7BS02 (part 31, 2.15): pure readings of `REGIONS` and `APP_REGION`; no database.
  'isRegionalDeployment',
  // T01AS06: a pure check of a name against the reserved list; it reaches no database.
  'isReservedSubdomain',
  // Keeper repairs 3 (KR3-23): a pure look-up of an error in the set of those that ended a write
  // while it waited for the tenant's locks; it reaches no database and changes nothing.
  'isWriteHeldUp',
  // TS6CS06: hands a promise to the platform's `waitUntil`; it reaches no database.
  'keepAlive',
  // TS6AS04a (part 30, 4.1): the registry list through `platform_api.databases_list`, read only;
  // it opens no tenant connection and no transaction.
  'listDatabases',
  // TS6AS03: pure (see credentialAad).
  'loadSecretKeys',
  // TS7BS13 (part 31, 2.19): the ids of the databases this region serves, from the registry's list
  // and the environment; it opens no tenant connection and no transaction.
  'localDatabaseIds',
  // T11AS03 (part 11, 4.1): the tables of the flag, read with one fixed select inside the given
  // transaction; opens nothing.
  'logTables',
  'markEventDone',
  // TUI04 (own name, migration 5941): as `markPersonal`, its one fixed upsert and nothing more.
  'markNameLater',
  // TUP5S02 (part 47, 4): one fixed upsert of the row of the given user in the given transaction;
  // opens nothing.
  'markPersonal',
  // TOF1S09b: takes a mark off an error the caller has; it reaches no database.
  'markUndone',
  'metaHash',
  'newSalt',
  // T01AS08: a pure normalisation of a hostname (lower case, no port, no trailing dot), the one
  // `resolveTenant` uses; the session host is stored with it. It reaches no database.
  'normaliseHost',
  'noteHostChange',
  // TOF1S09a (design part 42, 3.5): a pure reading of a `BillingState` the caller already has
  // (whether an offer is in force); it reaches no database.
  'offerInForce',
  // TS6AS03: pure (see credentialAad).
  'openSecret',
  // T12HS01: whether the addresses of erp_ops are set, by name; it reaches no database.
  'opsConfigured',
  // T11AS03: one fixed select of the given transaction's tenant on both outbox tables.
  'outboxRow',
  // TUP5S01 (part 47, 4): these two and `personalUser` are pure builders; they reach no database.
  'ownColumns',
  'ownRows',
  'parseKeyRing',
  // TS10AS04: the input gate of a generated table's plan (zod); a pure check, no database.
  'parseTypeTablePlan',
  // The SQL text of one condition on `platform.tenant_operations` (a paused automatic deletion),
  // for a caller's own read; reaches no database.
  'pausedDeletionSql',
  // T12IS02 (design part-12-t12i, 6): `personPlaceKeys` and `restoredPlaceKeys` are pure readings of
  // PERSON_TABLES and PERSON_ELSEWHERE; they reach no database.
  'personPlaceKeys',
  'personalUser',
  'pingDb',
  // T12HS01: one fixed read of the role catalog over the caller's own connection.
  'plainRoleProblem',
  'planHash',
  'platformApi',
  // TAB3S03c: `platformApi` over a platform transaction the caller already has (`authDb`); it opens
  // nothing and reaches no tenant.
  'platformApiIn',
  // TIMPS1S10c: a pure parse of a setting's text into a positive whole number; no database.
  'positiveIntegerOr',
  'probeIsolation',
  'processOutbox',
  // T11FS01 (part 11, 2.10): one fixed owner-function call each on the admin pool of a tenant
  // database, outside any transaction, as `purgeTenantData`; the functions check the table, the
  // limit and the tenant.
  'purgeOrder',
  'purgeTenantBatch',
  'purgeTenantData',
  // T06AS03 (part 6, 2.2, 2.3): the feed's reader runs in the caller's read transaction; the
  // heads are two fixed reads of `feed.ticks` (no tenant data) on the client pool.
  // T12GS03b (design part 12, 2.28): one fixed read of the given transaction's tenant on the
  // audit log (both tables); opens nothing.
  'readAuditPage',
  'readChanges',
  'readFeedHeads',
  'recordEventDone',
  // TS7BS02 (part 31, 2.15): pure readings of `REGIONS` and `APP_REGION`; no database.
  'regionCursor',
  'registerPreCommitCheck',
  // TRST1S03: adds a host suffix the snapshot host rule accepts; it reaches no database.
  'registerSnapshotHostSuffix',
  // TS10AS05 (part 33, 2.5, 2.6): pure renderers of generated migrations from a validated plan;
  // they return text and reach no database (the migrator applies it, TS10AS06).
  'renderColumns',
  'renderCreate',
  'renderIndex',
  'renderParity',
  // TS10AS12 (part 33, 4.1, 10): replays one tenant's verified generated-migration ledger rows on
  // another database, as the migrator (URLs or variables given by the caller); DDL and ledger
  // rows only, no tenant data and no handle leaves it.
  'replayGeneratedMigrations',
  // T12HS06: one fixed statement on the platform connection the caller gives, which calls
  // `platform_api.tenant_config_report`; no tenant database.
  'reportConfigStates',
  // TS9AS01 (part 32, 2.13): the state of a tenant database's reporting copy; fixed statements
  // outside any transaction, no tenant set, through the pools of tenant-db.ts; it writes nothing.
  'reportingState',
  // T11AS03: forgets the flags this process read; reaches no database.
  'resetLogFlagCache',
  // T06CS11a: the pure part of `resolveTenant` (the hostname it would look up, or null); it
  // reaches no database.
  'resolvableHost',
  'resolveTenant',
  // TRST1S01 (part 38): one fixed owner-function call each on the tenant's admin pool, outside
  // any transaction, as `purgeTenantData`; the functions check the table and the tenant.
  'restoreStageClear',
  'restoreStagePut',
  'restoredPlaceKeys',
  // TS6AS03: pure (see credentialAad).
  'sealSecret',
  // TWS1S03b (Q45.112): holds the process to a few connections and a time per statement; takes
  // numbers, answers nothing and opens nothing.
  // TS7BS02 (part 31, 2.15): pure readings of `REGIONS` and `APP_REGION`; no database.
  'servedDatabaseRegions',
  'servesDatabase',
  'servingRegion',
  'setDbLimits',
  'setDbRole',
  // T06CS03 (part 6, 2.9): the cap on database work per tenant. The setter of a tenant's cap and
  // the two readers of its counters change numbers in memory only; the pure helper reads limits.
  // None opens a transaction or reaches a pool.
  'setTenantWorkLimit',
  'setTransactionLimitMs',
  'settleEvents',
  // T11AS03: one fixed update of the given transaction's tenant on both outbox tables.
  'settleOutboxRows',
  // TRST1S03 (part 38, 4.3): read-only handles on a snapshot copy (`begin read only` on a pool of
  // its own, sessions with `default_transaction_read_only`); no writable transaction.
  'snapshotPlatformDb',
  'snapshotTenantDb',
  // T12GS06b: the limit of a wait on the lock of staff changes, a number; reaches no database.
  'staffChangeWaitMs',
  // T12HS03: the ids of every tenant database, from the environment and the registry's list; it
  // opens no tenant database and no credential.
  'staffDatabaseIds',
  // TUI08 (migration 5984): a pure reading of a jsonb map that an old server stored as text; it
  // reaches no database.
  'storedMap',
  'sweepCommands',
  // TS7BS04 (part 31, 2.19): one page of tenant ids through a `platform_api` function; no tenant data.
  'sweepLocalTenants',
  // T11AS08 (design 2.8): fixed deletes (or, with `look`, counts) of the given transaction's
  // tenant on the old outbox and jobs_done; opens nothing.
  'sweepOldLogs',
  'takeTenantWorkOver',
  // TS6AS04a: the ids of the tenant databases the role can reach (environment and registry); it
  // reads the registry and the role's own credentials through platformApi, opens no tenant pool.
  // T12HS15b: runs the role check of kind `ops` and writes one line at most; hands out nothing.
  'tellUnsafeOps',
  'tenantDatabaseIds',
  // TWS9-F1: one empty write of one tenant that is taken back; whether its database takes writes.
  'tenantIsOpen',
  // T12HS03: fixed reads of `staff_reach.state()` and the role catalog on the `erp_ops` and `erp_admin`
  // pools of one tenant database; it answers a role's name and no handle.
  'tenantReach',
  // Chain F, repairs 21 (part 11, 2.10): the names of the tables that hold a row of the tenant:
  // the owner function of `purgeTenantBatch`, as the role of the database's reach, in a transaction
  // it always rolls back; it hands out no row and no handle.
  'tenantRowsLeft',
  // TRST1S02 (part 38, 2.4): a pure comparison of catalog table names with the restore manifest;
  // it reaches no database.
  'tenantTableIssues',
  'tenantWorkInUse',
  'tenantWorkSettingsOf',
  // TS6CS06 (part 30, 2.15): one fixed platform call (`platform_api.database_touch`) for one database
  // id; it opens no tenant connection and no transaction.
  'touchDatabase',
  // T11AS03: one fixed update of one outbox row of the given transaction's tenant, v2 then old.
  'updateOutboxRow',
  // T12GS03b: the UUID version 7 floor of a time, as `tenant_fn.uuid7_floor`; reaches no database.
  'uuid7Floor',
  // TS7BS12 (part 31, 2.18): the scope in which provisioning may reach another region's database;
  // it runs the function it is given and opens nothing.
  'withCrossRegion',
  // T12HS03: runs a function in a scope in which a `getTenantDb` handle without a role opens its
  // tenant by `tenantReach`; opens nothing itself.
  'withTickReach',
  // TS6CS06: runs a function in a scope that only stops the touch of one database id.
  'withoutTouch',
  // T12D repair: one more audit row (one fixed insert) in the given transaction of a commitChange,
  // for a change recorded with that one or not at all; opens nothing.
  'writeAuditEntry',
  'writeEvent',
  'writePointer',
];
const WRITE_NAMES = /transaction|write|begin|pool|sql|connect|conn|tenantDbFor/i;
// The exports whose name says "write": they take the transaction of commitChange and open none.
// `writeAuditEntry` (T12D repair) joined the first two.
const WRITES_INTO_TX = ['writeAuditEntry', 'writeEvent', 'writePointer'];
// The two whose name says "transaction" (T02AS11): the setter of the deadline of the process's
// later transactions, which opens none, and the error of a transaction past it.
const NAMES_THE_LIMIT = ['TransactionTimeoutError', 'setTransactionLimitMs'];
// TRST1S01: the text of the swap's statement (part 38), which the swap runs in the transaction of
// its commitChange; a string, no function. TS9BS04: the change feed's epoch and horizon as SQL
// expressions for the select list of a caller's own read; strings too.
// `pausedDeletionSql` answers such a text for the alias it is given.
const STATEMENT_TEXT = [
  'FEED_EPOCH_SQL',
  'FEED_HORIZON_SQL',
  'RESTORE_SWAP_SQL',
  'pausedDeletionSql',
];
// TS10AS05: a pure check of rendered DDL text (part 33, 2.6); it parses a string and runs nothing.
const CHECKS_TEXT = ['checkRenderedSql'];
// Keeper repairs 3: a pure check of a caught error, which says whether a write was held up.
const CHECKS_ERROR = ['isWriteHeldUp'];

describe('the write path is the only writable tenant transaction (§5.1)', () => {
  it('lists the functions of the entry point: a new one must be reviewed here', () => {
    const functions = Object.entries(entry)
      .filter(([, value]) => typeof value === 'function' && !/^[A-Z]/.test(value.name))
      .map(([name]) => name)
      .sort();
    expect(functions).toEqual(ENTRY_FUNCTIONS);
  });

  it('exports no function whose name suggests a transaction, or a pool or a connection, but the two that write into a given transaction and the two of the transaction limit', () => {
    const names = Object.keys(entry).filter((n) => WRITE_NAMES.test(n));
    expect(names.sort()).toEqual(
      [
        ...WRITES_INTO_TX,
        ...NAMES_THE_LIMIT,
        ...STATEMENT_TEXT,
        ...CHECKS_TEXT,
        ...CHECKS_ERROR,
      ].sort(),
    );
    expect(typeof entry.RESTORE_SWAP_SQL).toBe('string');
    expect(typeof entry.FEED_EPOCH_SQL).toBe('string');
    expect(typeof entry.FEED_HORIZON_SQL).toBe('string');
    expect(typeof entry.pausedDeletionSql('o')).toBe('string');
    expect(new entry.TransactionTimeoutError(1)).toBeInstanceOf(Error);
    // The check answers yes or no about an error, and no for any it was not given.
    expect(entry.isWriteHeldUp.length).toBe(1);
    expect(entry.isWriteHeldUp(new Error('x'))).toBe(false);
    // The setter takes a number of milliseconds and returns nothing: no handle, no transaction.
    expect(entry.setTransactionLimitMs.length).toBe(1);
    expect(() => entry.setTransactionLimitMs(0)).toThrow(TypeError);
    expect(entry.setTransactionLimitMs(5000)).toBeUndefined();
  });

  it('writeEvent, writePointer and recordEventDone only add fixed statements, for the tenant of the given transaction, to it', async () => {
    const tenantId = '00000000-0000-4000-8000-000000000002';
    const outboxId = '00000000-0000-4000-8000-000000000003';
    for (const flag of ['legacy', 'v2'] as const) {
      // The flag of the log tables comes from the per-process seam: no statement reads it.
      testing.useTestLogFlag(flag);
      const outbox = flag === 'v2' ? 'tenant.outbox_v2' : 'tenant.outbox';
      const sent: { text: string; params: readonly unknown[] }[] = [];
      const tx = {
        tenantId,
        query: async (text: string, params: readonly unknown[] = []) => {
          sent.push({ text, params });
          return [];
        },
      };
      const id = await entry.writeEvent(tx, { topic: 'x.y', payload: { a: 1 } });
      await entry.writePointer(tx, { outboxId, topic: 'x.y' });
      await entry.recordEventDone(tx, outboxId, 'on.x', ['on.x']);
      expect(sent.map((s) => s.text.split(/\s+/).slice(0, 3).join(' '))).toEqual([
        `insert into ${outbox}`,
        'insert into jobs.due',
        'insert into jobs.due',
        'with v2 as',
        'insert into tenant.jobs_done',
        'with v2 as',
      ]);
      // The one statement that reads: the row lock on the event itself, in either outbox table,
      // before it is recorded; then the event is closed in either table.
      expect(sent[3]?.text).toMatch(
        /^with v2 as materialized \(select 1 from tenant\.outbox_v2 o\s[^;]*\sfor update\),\s+old as materialized \(select 1 from tenant\.outbox o\s[^;]*\sfor update\)/,
      );
      expect(sent[3]?.params).toEqual([tenantId, outboxId]);
      expect(sent[5]?.text).toMatch(
        /^with v2 as \(update tenant\.outbox_v2 o set processed_at = now\(\)[^;]*\)\s+update tenant\.outbox o set processed_at = now\(\)/,
      );
      for (const { text, params } of sent) {
        expect(text).not.toMatch(/returning|begin|commit|;/i);
        expect(params[0]).toBe(tenantId);
      }
      expect(sent[1]?.params.slice(1, 3)).toEqual([id, 'x.y']);
      expect(sent[2]?.params.slice(1, 3)).toEqual([outboxId, 'x.y']);
    }
  });

  it('writeAuditEntry only adds one fixed insert, for the tenant of the given transaction, to it', async () => {
    const tenantId = '00000000-0000-4000-8000-000000000002';
    const actor = { userId: null, staffId: null, requestId: 'r' };
    for (const flag of ['legacy', 'v2'] as const) {
      testing.useTestLogFlag(flag);
      const sent: { text: string; params: readonly unknown[] }[] = [];
      const tx = {
        tenantId,
        query: async (text: string, params: readonly unknown[] = []) => {
          sent.push({ text, params });
          return [];
        },
      };
      const object = { kind: 'x', id: '1' };
      await entry.writeAuditEntry(tx, { actor, action: 'x.y', object, detail: { a: 1 } });
      expect(sent).toHaveLength(1);
      const table = flag === 'v2' ? 'tenant.audit_log_v2' : 'tenant.audit_log';
      expect(sent[0]?.text.startsWith(`insert into ${table}\n`)).toBe(true);
      expect(sent[0]?.text).not.toMatch(/returning|begin|commit|;/i);
      expect(sent[0]?.params[0]).toBe(tenantId);
      expect(sent[0]?.params.slice(2)).toEqual([null, null, 'x.y', 'x', '1', '{"a":1}', 'r']);
    }
  });

  it('writeEvent with a stand-in transaction reads the flag with one fixed select, and a missing row writes as before part 11', async () => {
    const tenantId = '00000000-0000-4000-8000-000000000002';
    const sent: string[] = [];
    const tx = {
      tenantId,
      query: async (text: string) => {
        sent.push(text);
        return [];
      },
    };
    await entry.writeEvent(tx, { topic: 'x.y', payload: null });
    expect(sent[0]).toBe(`select value from lifecycle.settings where key = 'logs'`);
    expect(sent[1]?.startsWith('insert into tenant.outbox\n')).toBe(true);
    expect(sent).toHaveLength(3);
  });

  it('keeps the writable transaction and the pools out of every entry point of the package', () => {
    const exported = JSON.parse(readFileSync(PACKAGE, 'utf8')).exports as Record<string, string>;
    // `./queue` is the job queue of T02AS04 (design part-02 2.1): it reaches `jobs` and `pgboss`
    // as `erp_dispatch` and holds no tenant transaction. `./storage` holds the storage state
    // helpers of T02BS01 (design part-02 2.15): migrator only, a tenant's state written through
    // commitChange, the database default by one fixed statement each.
    // `./queue-figures` reads the queue's figures as the app roles through the functions of migration
    // 3011 (TS6BS14c): no tenant transaction, no handle and no pool leaves it.
    // `./snapshot-fake` is the fake restore source's database work (TRST1S03, part 38 2.3): local
    // copies made as the local superuser, never exported from `.`.
    expect(Object.keys(exported).sort()).toEqual([
      '.',
      './id',
      './neon-api',
      './queue',
      './queue-figures',
      './snapshot-fake',
      './storage',
      './testing',
    ]);
    for (const name of [
      'runWriteTransaction',
      'runOutboxTransaction',
      'tenantPool',
      'tenantDbFor',
    ]) {
      expect(Object.keys(entry)).not.toContain(name);
      expect(Object.keys(testing)).not.toContain(name);
      expect(Object.keys(queueModule)).not.toContain(name);
      expect(Object.keys(queueFigures)).not.toContain(name);
      expect(Object.keys(snapshotFake)).not.toContain(name);
      expect(Object.keys(storageModule)).not.toContain(name);
    }
    expect(Object.keys(storageModule).sort()).toEqual([
      'recordStorageDefault',
      'setRecordStorage',
      'setRecordStorageDefault',
    ]);
    expect(Object.keys(idModule)).toEqual(['newId']);
  });

  it('opens a transaction only in tenant-db.ts and the platform and test seams, and calls runWriteTransaction only from write-path.ts', () => {
    const opening = files.filter((f) => opensTransactions.test(source(f))).sort();
    expect(opening).toEqual(
      [
        // T11FS09: the owner side of the archive runs (`pnpm db:parts`; not exported from the entry):
        // `platform.archive_runs` on a platform connection of the migrator; on a tenant database
        // only whether a part exists. The drop itself is `dropArchivedPartOn` of dated-parts.ts.
        'archive-drop.ts',
        // TS6CS07: the size of one tenant database, one read on the admin pool (`tenantStatement`).
        'capacity.ts',
        // T06AS03: the feed's heads (two reads of `feed.ticks`) and `feed.expire()`, outside
        // any transaction on the client pool of one tenant database (`tenantStatement`).
        'change-feed.ts',
        // TS6BS10: the stages of a new tenant database, on the migrator's connection to the platform
        // database and the host's owner connection; owner code only (not exported from the entry),
        // no tenant data. TS6BS10a: before a drop it looks whether any tenant is left there (ids,
        // states and "a row exists"), in a transaction that is always rolled back.
        'create.ts',
        // T11AS02a: the status read on the admin pool, and the owner run of the dated parts (one
        // transaction on a migrator connection; not exported from the entry).
        'dated-parts.ts',
        // TS10AS06: the generated-migrations phase, as the migrator (part 33, 2.2, 2.6).
        'generated/apply.ts',
        // TS10AS12: the replay of one tenant's generated migrations, as the migrator (part 33, 4.1).
        'generated/replay.ts',
        // TS6BS02: `create database` and `drop database` as the local superuser, refused off
        // localhost; and two catalog reads on the owner URL an operator gives. Owner code only (not
        // exported from the entry), no tenant data.
        'hosts/local.ts',
        'hosts/postgres.ts',
        // TS6BS01: the login roles of a new database, made on the host's owner connection; owner
        // code only (not exported from the entry), no tenant data.
        'hosts/roles.ts',
        'isolation-probe.ts',
        // T11AS07: the switch of the audit log, owner code only (not exported from the entry): the
        // flag of each database on the migrator pool and the tenant list on a platform connection.
        'logs-switch.ts',
        // TS6BS07: the registry rows, read on one migrator connection to the platform database;
        // owner code only (not exported from the entry), no tenant data.
        'migrate-targets.ts',
        'migrate.ts',
        // What migrate.ts shares with the owner's code: the migrator's connection, and the id and the
        // migration list a tenant database holds; not exported from the entry, no tenant data.
        'migrator.ts',
        'online.ts',
        // T12HS02a, T12HS02b: the rights of erp_ops and erp_admin, from the catalog and the record of
        // the state alone, on the migrator's connection of a migrate run or of the command that
        // changes the state (not exported from the entry); no row of a tenant is read or written.
        'ops-reach.ts',
        'platform-api.ts',
        // TWS1S11b: a part of the platform's own pool for the counts of the door (`reserve` of the pool
        // platform-api.ts hands it); it sends nothing, opens no pool and never sees a tenant's.
        'platform-share.ts',
        // T11FS01: the owner-function calls of the batch deletion, as the role of the reach.
        'purge.ts',
        // TS6BS14c: the figures of the queue, each one call of a `jobs.*` function in a transaction
        // of its own with a time limit, on the pool of the client or of the role the staff side is reached by (T12H).
        'queue-figures.ts',
        // T12HS03: the look that decides as which role a tenant database is opened for background
        // work: fixed reads of its reach record and the role catalog, no row of a tenant.
        'reach.ts',
        // TS6BS06: the owner's writes to `platform.databases` and `platform.database_credentials` on
        // the caller's migrator connection; owner code only (not exported from the entry), no
        // tenant data.
        'registry-write.ts',
        // TUI08: `pnpm db:repair-5984` runs the file of that migration once more, as the migrator, on
        // two platform tables; not exported from the entry.
        'repair-5984.ts',
        // TRST1S01: the two owner-function calls of the restore stage on the admin pool.
        'restore.ts',
        // The one read of a connection's own role and the check of a named one, over the caller's
        // connection; in role-safety.ts until TS7B's merge of main.
        'role-check.ts',
        // T12HS02b: the advisory lock of a migrate run, on the migrator's connection of the caller
        // (not exported from the entry); no table is read or written.
        'runner-lock.ts',
        // TRST1S03: the snapshot reads (read only) and the fake source's superuser connection.
        'snapshot-fake.ts',
        'snapshot.ts',
        // The default of one tenant database (`storage.defaults`), as the migrator (T02BS01),
        // through `tenantStatement`.
        'storage.ts',
        'tenant-db.ts',
        'testing.ts',
        // TS6BS08: the recorded migrations of each database, read on a read-only migrator
        // connection; owner code only (not exported from the entry), no tenant data.
        'versions.ts',
      ].filter((f) => files.includes(f)),
    );
    const writable = files.filter((f) => /read write/.test(source(f)));
    expect(writable).toEqual(['tenant-db.ts']);
    const callers = files.filter((f) => /runWriteTransaction/.test(source(f))).sort();
    expect(callers).toEqual(['tenant-db.ts', 'write-path.ts']);
    // Inside write-path.ts: `commitChange`, `runOutboxTransaction` and, with one constant statement,
    // `insertBeacon` (TWS3S02).
    const opened = source('write-path.ts').match(/\brunWriteTransaction(?:<[^>]*>)?\(.*/g) ?? [];
    expect(opened).toHaveLength(3);
    expect(opened.filter((line) => line.includes('(db, fn)'))).toHaveLength(1);
    const beacons = files.filter((f) => /\binto\s+tenant\.site_beacons\b/.test(source(f)));
    expect(beacons).toEqual(['site-beacons.ts']);
    const outboxCallers = files.filter((f) => /runOutboxTransaction/.test(source(f))).sort();
    expect(outboxCallers).toEqual(['outbox.ts', 'write-path.ts']);
    expect(Object.keys(tenantDb)).toContain('runWriteTransaction');
  });

  it('gives a tenant handle that only reads, and refuses a handle that did not come from getTenantDb', async () => {
    const db = entry.getTenantDb('00000000-0000-4000-8000-000000000001');
    expect(Object.keys(db).sort()).toEqual(['read', 'tenantId']);
    const forged = { tenantId: db.tenantId, read: db.read } as TenantDb;
    const change = {
      actor: { userId: null, staffId: null, requestId: 'r' },
      action: 'x.y',
      object: { kind: 'x', id: '1' },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => 1,
      audit: () => null,
      events: () => [{ topic: 'x.y', payload: null }],
    };
    await expect(entry.commitChange(forged, change)).rejects.toBeInstanceOf(TypeError);
  });
});
