// The connections of a tenant (docs/design/part-08.md 3.1 and 4.2): rows of
// `tenant.integration_connections`, read through the tenant read transaction and changed only
// through `commitChange`. The secret box is returned sealed; only `callConnector` opens it to
// call, `updateConnection` to reseal the secrets it keeps, and the OAuth token store
// (`oauth/store.ts`) to put the tokens in. Nothing here returns, logs or audits a secret value.
//
// The names of `OAUTH_SECRET_NAMES` belong to the platform's OAuth code: an administrator never
// gives one (`unknown_secret`), `connections.list` never shows one, an update that keeps the
// connection where it is keeps them, and an update that moves it (host, `auth`, `authHeader`) or
// gives or clears a value of its own client (`ConnectionOAuth`) drops them with the connection's
// `tenant.integration_oauth` row. One lock order everywhere:
// the `integration_connections` row first, then the `integration_oauth` row.
import type { JsonObject } from '@erp/config';
import { type Actor, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { egress } from '../adapters/egress.ts';
import { isOwnHost } from '../domain.ts';
import {
  accountHosts,
  CONNECTOR_PORTS,
  type ConnectorDef,
  ConnectorInputError,
  clientSecretNames,
  getConnector,
  hostOf,
  hostsForm,
  OAUTH_SECRET_NAMES,
  policyFor,
  settingIssues,
  splitSecrets,
} from './registry.ts';
import { openSecrets, type SecretBox, SecretsUnavailableError, sealSecrets } from './secret-box.ts';

/** One row of `tenant.integration_connections`, its columns in camelCase. */
export interface ConnectionRow {
  tenantId: string;
  id: string;
  key: string;
  name: string;
  connector: string;
  host: string;
  settings: JsonObject;
  /** Null when no secret is set. */
  secretBox: SecretBox | null;
  secretNames: string[];
  status: 'active' | 'disabled';
  version: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  updatedBy: string | null;
  lastTestAt: Date | null;
  lastTestOk: boolean | null;
  lastTestCode: string | null;
}

interface ConnectionSqlRow {
  [column: string]: unknown;
  tenant_id: string;
  id: string;
  key: string;
  name: string;
  connector: string;
  host: string;
  settings: JsonObject;
  secret_box: SecretBox | null;
  secret_names: string[];
  status: 'active' | 'disabled';
  version: number;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
  last_test_at: Date | null;
  last_test_ok: boolean | null;
  last_test_code: string | null;
}

const SELECT_CONNECTION = `select tenant_id::text, id::text, key, name, connector, host, settings,
  secret_box, secret_names, status, version, created_at, updated_at, created_by::text,
  updated_by::text, last_test_at, last_test_ok, last_test_code
  from tenant.integration_connections`;

function toConnection(row: ConnectionSqlRow): ConnectionRow {
  return {
    tenantId: row.tenant_id,
    id: row.id,
    key: row.key,
    name: row.name,
    connector: row.connector,
    host: row.host,
    settings: row.settings ?? {},
    secretBox: row.secret_box ?? null,
    secretNames: [...(row.secret_names ?? [])],
    status: row.status,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    lastTestAt: row.last_test_at,
    lastTestOk: row.last_test_ok,
    lastTestCode: row.last_test_code,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One connection of this tenant in one read transaction, or null (also for a malformed id). */
export async function readConnection(db: TenantDb, id: string): Promise<ConnectionRow | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  return db.read(async (tx) => {
    const rows = await tx.query<ConnectionSqlRow>(`${SELECT_CONNECTION} where id = $1::uuid`, [id]);
    const row = rows[0];
    return row ? toConnection(row) : null;
  });
}

/** One connection of this tenant by its key, or null (also for a malformed key). */
export async function readConnectionByKey(
  db: TenantDb,
  key: string,
): Promise<ConnectionRow | null> {
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) return null;
  return db.read(async (tx) => {
    const rows = await tx.query<ConnectionSqlRow>(`${SELECT_CONNECTION} where key = $1`, [key]);
    const row = rows[0];
    return row ? toConnection(row) : null;
  });
}

/**
 * What a kept answer of a connection depends on: it changes with every `updateConnection` and with
 * a connection removed and made again under the same id (which starts at version 1 again). It does
 * not change with an OAuth token refresh, nor when somebody signs an OAuth connection in to another
 * account (`storeTokens` of `oauth/store.ts` raises no version). That is harmless while only the
 * `http` connector gives rows; the first OAuth connector with `ConnectorOperation.rows` must pin
 * the sign-in here too.
 */
export function connectionPin(row: ConnectionRow): string {
  return `${row.version}:${row.createdAt.toISOString()}`;
}

/**
 * One connection of this tenant read inside a write transaction with a row lock (`update` or
 * `key share`), or null (also for a malformed id). The box it returns is the box as it is under
 * the lock: what a writer opens and seals again.
 */
export async function lockConnection(
  tx: TenantWriteTx,
  id: string,
  mode: 'update' | 'key share',
): Promise<ConnectionRow | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const lock = mode === 'update' ? 'for update' : 'for key share';
  const rows = await tx.query<ConnectionSqlRow>(
    `${SELECT_CONNECTION} where id = $1::uuid ${lock}`,
    [id],
  );
  const row = rows[0];
  return row ? toConnection(row) : null;
}

/** Whether a secret name belongs to the platform's OAuth code (`OAUTH_SECRET_NAMES`). */
export function isReservedSecret(name: string): boolean {
  return OAUTH_SECRET_NAMES.includes(name);
}

/** JSON text of a value with the members of every object in the order of their names. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value ?? null);
  const members = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, v]) => `${JSON.stringify(name)}:${canonicalJson(v)}`);
  return `{${members.join(',')}}`;
}

/**
 * The owner id a connection's box is sealed for (the additional data of design 2.14): the row,
 * and where and how its secrets are sent, which is its connector, its host and its settings (the
 * base URL with its path, `auth`, `authHeader`). The box is the one part of a row that a writer
 * of the table who holds no key cannot make: the staff side, the migrator, a restored copy. With
 * the id alone as owner such a writer could point the row at another host and have the next call
 * carry the secrets there. `createConnection` and `updateConnection` seal for the host they store
 * (the one `connections.list` shows); `callConnector` opens for the host the request is built
 * for. A row changed by anything else keeps a box that opens nowhere.
 */
export function boxOwner(c: {
  id: string;
  connector: string;
  host: string;
  settings: JsonObject;
}): string {
  return `[${[c.id, c.connector, c.host].map((part) => JSON.stringify(part)).join(',')},${canonicalJson(c.settings)}]`;
}

// ---------- Changes and listings (docs/design/part-08.md 2.15 and 4.2) ----------
// Every change goes through `commitChange`; audit details and event payloads name settings and
// secrets, never a value. A secret value is held only between the input and `sealSecrets`.

/** One problem of an input: `{ path, code }`, the gate's code in `message` for `host`. */
export interface ConnectionIssue {
  path: string;
  code: string;
  message?: string;
}

/** The input was refused; the procedures answer `VALIDATION` with these issues. */
export class ConnectionInputError extends Error {
  readonly issues: ConnectionIssue[];
  constructor(issues: ConnectionIssue[]) {
    super(`connection refused: ${issues.map((i) => `${i.code} at ${i.path}`).join(', ')}`);
    this.name = 'ConnectionInputError';
    this.issues = issues;
  }
}

/** A repeated id on create, or a stale `expectedVersion` on update: `CONFLICT`. */
export class ConnectionConflictError extends Error {
  readonly reason: 'id_taken' | 'version';
  constructor(reason: 'id_taken' | 'version') {
    super(`connection conflict: ${reason}`);
    this.name = 'ConnectionConflictError';
    this.reason = reason;
  }
}

/** No connection of this tenant has the id: `NOT_FOUND`. */
export class ConnectionNotFoundError extends Error {
  constructor() {
    super('connection not found');
    this.name = 'ConnectionNotFoundError';
  }
}

export const MAX_SECRET_LENGTH = 4096;
export const MAX_TESTS_PER_HOUR = 10;
const MAX_SETTINGS_BYTES = 8192;
const KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
const LINE_BREAK = /[\r\n]/;
const SETTINGS_SIZE_CHECK = 'integration_connections_settings_size';
const KEY_INDEX = 'integration_connections_key_idx';

/** The SQLSTATE and the constraint of a database error (the driver names it `constraint_name`). */
function violationOf(error: unknown): { code?: string; constraint?: string } {
  const e = error as { code?: unknown; constraint_name?: unknown } | null;
  return {
    ...(typeof e?.code === 'string' ? { code: e.code } : {}),
    ...(typeof e?.constraint_name === 'string' ? { constraint: e.constraint_name } : {}),
  };
}

/**
 * Text PostgreSQL does not store as given: a NUL character, or half of a surrogate pair (`text`
 * refuses the first, `jsonb` both). Refused here, so it is an issue of the input and never a
 * failed statement.
 */
function unstorable(text: string): boolean {
  return text.includes('\u0000') || /\p{Cs}/u.test(text);
}

/** Whether a JSON value holds unstorable text anywhere, in a value or in a member name. */
function holdsUnstorable(value: unknown): boolean {
  if (typeof value === 'string') return unstorable(value);
  if (Array.isArray(value)) return value.some(holdsUnstorable);
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(value).some(([name, v]) => unstorable(name) || holdsUnstorable(v));
}

function refuse(issues: ConnectionIssue[]): never {
  throw new ConnectionInputError(issues);
}

/** The key and name problems of a create or update. */
function nameIssues(input: { key?: string; name?: string }): ConnectionIssue[] {
  const issues: ConnectionIssue[] = [];
  if (input.key !== undefined && !KEY_PATTERN.test(input.key)) {
    issues.push({ path: 'key', code: 'invalid' });
  }
  if (input.name !== undefined) {
    const length = [...input.name.trim()].length;
    if (length < 1 || [...input.name].length > 100 || unstorable(input.name)) {
      issues.push({ path: 'name', code: 'invalid' });
    }
  }
  return issues;
}

/**
 * The setting problems: the connector's own checks, text the table cannot hold and the size the
 * table allows. The size here is of the JSON as this process writes it, which is never longer than
 * the `jsonb` text the table measures (that one has a space after each `:` and `,` and writes
 * numbers without an exponent): it refuses early what is certainly too long, and
 * `refuseTooLarge` answers what only the table's own check finds.
 */
function settingsIssues(def: ConnectorDef, settings: JsonObject): ConnectionIssue[] {
  const issues: ConnectionIssue[] = settingIssues(def, settings);
  for (const [name, value] of Object.entries(settings)) {
    const path = `settings.${name}`;
    if (holdsUnstorable(value) && !issues.some((i) => i.path === path)) {
      issues.push({ path, code: 'invalid_setting' });
    }
  }
  if (Buffer.byteLength(JSON.stringify(settings), 'utf8') > MAX_SETTINGS_BYTES) {
    issues.push({ path: 'settings', code: 'invalid_setting' });
  }
  return issues;
}

/** Refuses the input when a statement failed on the table's size check of `settings`. */
function refuseTooLarge(error: unknown): void {
  const { code, constraint } = violationOf(error);
  if (code === '23514' && constraint === SETTINGS_SIZE_CHECK) {
    refuse([{ path: 'settings', code: 'invalid_setting' }]);
  }
}

/** The problems of given secret values: unknown names, too long, empty or with a line break. */
function secretIssues(
  def: ConnectorDef,
  secrets: Readonly<Record<string, string | null>>,
): ConnectionIssue[] {
  const issues: ConnectionIssue[] = [];
  const known = new Set(def.secrets.map((s) => s.name));
  for (const [name, value] of Object.entries(secrets)) {
    const path = `secrets.${name}`;
    if (!known.has(name)) issues.push({ path, code: 'unknown_secret' });
    else if (value === null) continue;
    else if (typeof value !== 'string' || value === '' || LINE_BREAK.test(value)) {
      issues.push({ path, code: 'secret_invalid' });
    } else if (value.length > MAX_SECRET_LENGTH) issues.push({ path, code: 'secret_too_long' });
  }
  return issues;
}

/**
 * The connector's own refusal of the secret values it would hand to the gate. It sees what it sees
 * at a call: no refresh token and no client of the connection.
 */
function derivedIssues(def: ConnectorDef, values: Record<string, string>): ConnectionIssue[] {
  try {
    def.deriveSecrets?.(splitSecrets(def, values).seen);
    return [];
  } catch (error) {
    if (error instanceof ConnectorInputError) return [{ path: error.path, code: 'secret_invalid' }];
    throw error;
  }
}

/**
 * The host problems of a connection's settings: the gate's URL check of `baseUrl` under the
 * connection's policy, and a host that is the platform's own (a workspace or custom domain). For
 * account hosts both checks run on the `api` and the `oauth` host, each under a policy of that one
 * host, and the issue stands at the setting that names the account.
 */
async function hostIssues(def: ConnectorDef, settings: JsonObject): Promise<ConnectionIssue[]> {
  const hosts = hostsForm(def);
  if (hosts.form === 'account') {
    const { api, oauth } = accountHosts(def, settings);
    for (const host of new Set([api, oauth])) {
      const policy = { hosts: [host], ports: [...CONNECTOR_PORTS] };
      const checked = egress().check(`https://${host}/`, policy);
      const message = !checked.ok ? checked.code : (await isOwnHost(host)) ? 'self_host' : null;
      if (message !== null) {
        return [{ path: `settings.${hosts.account.setting}`, code: 'host', message }];
      }
    }
    return [];
  }
  const path = 'settings.baseUrl';
  if (hosts.form === 'fromSetting') {
    const checked = egress().check(String(settings.baseUrl), policyFor(def, settings));
    if (!checked.ok) return [{ path, code: 'host', message: checked.code }];
  }
  if (await isOwnHost(hostOf(def, settings))) {
    return [{ path, code: 'host', message: 'self_host' }];
  }
  return [];
}

/** Seals the values for the box owner of a connection, or null for none; a missing key refuses the input. */
function seal(tenantId: string, owner: string, values: Record<string, string>): SecretBox | null {
  if (Object.keys(values).length === 0) return null;
  try {
    return sealSecrets(tenantId, owner, values);
  } catch (error) {
    if (error instanceof SecretsUnavailableError) {
      return refuse([{ path: 'secrets', code: 'secrets_unavailable' }]);
    }
    throw error;
  }
}

const sortedKeys = (o: object): string[] => Object.keys(o).sort();

export interface CreateConnectionInput {
  id: string;
  key: string;
  name: string;
  connector: string;
  settings: JsonObject;
  secrets?: Record<string, string>;
}

/** Adds a connection; the secret box is sealed for the tenant and the connection (`boxOwner`). */
export async function createConnection(
  db: TenantDb,
  actor: Actor,
  input: CreateConnectionInput,
  opts: { features: readonly string[] },
): Promise<{ id: string; version: number }> {
  const connector = getConnector(input.connector);
  if (connector === undefined) return refuse([{ path: 'connector', code: 'unknown_connector' }]);
  if (!opts.features.includes(connector.feature)) {
    refuse([{ path: 'connector', code: 'connector_off' }]);
  }
  const secrets = input.secrets ?? {};
  const issues = [
    ...(UUID.test(input.id) ? [] : [{ path: 'id', code: 'invalid' }]),
    ...nameIssues(input),
    ...settingsIssues(connector, input.settings),
    ...secretIssues(connector, secrets),
  ];
  if (issues.length === 0) issues.push(...derivedIssues(connector, { ...secrets }));
  if (issues.length === 0) issues.push(...(await hostIssues(connector, input.settings)));
  if (issues.length > 0) refuse(issues);
  const id = input.id.toLowerCase();
  const host = hostOf(connector, input.settings);
  const owner = boxOwner({ id, connector: connector.key, host, settings: input.settings });
  const box = seal(db.tenantId, owner, { ...secrets });
  const names = sortedKeys(secrets);
  return commitChange(db, {
    actor,
    action: 'connection.create',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async (tx) => {
      const taken = await tx.query<{ id: string; key: string }>(
        `select id::text, key from tenant.integration_connections
          where id = $1::uuid or key = $2`,
        [id, input.key],
      );
      if (taken.some((r) => r.id === id)) throw new ConnectionConflictError('id_taken');
      if (taken.length > 0) refuse([{ path: 'key', code: 'key_taken' }]);
    },
    apply: async (tx) => {
      try {
        await tx.query(
          `insert into tenant.integration_connections (tenant_id, id, key, name, connector, host,
             settings, secret_box, secret_names, created_by, updated_by)
           values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::text[],
             $10::uuid, $10::uuid)`,
          [
            tx.tenantId,
            id,
            input.key,
            input.name,
            connector.key,
            host,
            JSON.stringify(input.settings),
            box === null ? null : JSON.stringify(box),
            names,
            actor.userId,
          ],
        );
      } catch (error) {
        const e = violationOf(error);
        if (e.code === '23505' && e.constraint === KEY_INDEX) {
          refuse([{ path: 'key', code: 'key_taken' }]);
        }
        if (e.code === '23505') throw new ConnectionConflictError('id_taken');
        refuseTooLarge(error);
        throw error;
      }
      return { id, version: 1 };
    },
    audit: () => ({
      connector: connector.key,
      key: input.key,
      settings: sortedKeys(input.settings),
      secrets: names,
    }),
    events: () => [{ topic: 'connection.create', payload: { connectionId: id } }],
  });
}

export interface UpdateConnectionInput {
  id: string;
  expectedVersion: number;
  name?: string;
  /** Replaces the settings when given. */
  settings?: JsonObject;
  /** Per name: a value sets it, `null` clears it, an absent name keeps it. */
  secrets?: Record<string, string | null>;
  status?: 'active' | 'disabled';
}

/** The names of the settings whose values differ between two settings objects. */
function changedSettings(before: JsonObject, after: JsonObject): string[] {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names]
    .filter((n) => JSON.stringify(before[n] ?? null) !== JSON.stringify(after[n] ?? null))
    .sort();
}

/**
 * Changes a connection at its expected version. When the host, `auth` or `authHeader` changes,
 * every secret an administrator set must be given again or cleared in the same call
 * (`secrets_required`): a kept secret never follows a connection to another host or another way
 * of sending it. The OAuth tokens (`OAUTH_SECRET_NAMES`), which no administrator can give, are
 * dropped by such a move together with the connection's `integration_oauth` row, and so they are when
 * `clientId` or `clientSecret` of a connection with its own client is given (the same value too) or
 * cleared: no token of the old client stands beside the new one, a running refresh loses its lease
 * and the wait after a refusal ends. Any other update keeps them. A kept secret is kept only when the box opens for the row as it stands
 * (`secrets_unavailable`).
 *
 * The box is opened and sealed again inside the transaction, from the box as it is under the row
 * lock: a token write does not raise the version (no `CONFLICT` for the administrator), so a
 * refresh between the first read and the lock is kept, never overwritten by the older tokens.
 */
export async function updateConnection(
  db: TenantDb,
  actor: Actor,
  input: UpdateConnectionInput,
): Promise<{ version: number }> {
  const row = await readConnection(db, input.id);
  if (row === null) throw new ConnectionNotFoundError();
  if (row.version !== input.expectedVersion) throw new ConnectionConflictError('version');
  const def = getConnector(row.connector);
  if (def === undefined) return refuse([{ path: 'connector', code: 'unknown_connector' }]);
  const settings = input.settings ?? row.settings;
  const secrets = input.secrets ?? {};
  const issues = [
    ...nameIssues({ name: input.name }),
    ...(input.settings === undefined ? [] : settingsIssues(def, settings)),
    ...secretIssues(def, secrets),
  ];
  if (issues.length === 0 && input.settings !== undefined) {
    issues.push(...(await hostIssues(def, settings)));
  }
  if (issues.length > 0) refuse(issues);
  const host = input.settings === undefined ? row.host : hostOf(def, settings);
  const moved =
    host !== row.host ||
    settings.auth !== row.settings.auth ||
    settings.authHeader !== row.settings.authHeader;
  if (moved) {
    const missing = row.secretNames.filter(
      (name) => !isReservedSecret(name) && !Object.hasOwn(secrets, name),
    );
    if (missing.length > 0) {
      refuse(missing.map((name) => ({ path: `secrets.${name}`, code: 'secrets_required' })));
    }
  }

  const newClient = clientSecretNames(def).some((name) => Object.hasOwn(secrets, name));
  /** The tokens and the OAuth row go. */
  const signedOut = moved || newClient;

  const given = Object.entries(secrets);
  const set = given.filter(([, v]) => v !== null).map(([n]) => n);
  // The box is sealed for the row as it stands (`boxOwner`): a change of the settings that keeps
  // the secrets (the path of the base URL) opens it and seals it again for the row as it will be.
  const owner = boxOwner({ id: row.id, connector: row.connector, host, settings });

  const changed = [
    ...(input.name !== undefined && input.name !== row.name ? ['name'] : []),
    ...(input.status !== undefined && input.status !== row.status ? ['status'] : []),
  ];
  let current: ConnectionRow | null = null;
  const done = await commitChange(db, {
    actor,
    action: 'connection.update',
    object: { kind: 'connection', id: row.id },
    authorize: async () => {},
    validate: async (tx) => {
      current = await lockConnection(tx, row.id, 'update');
      if (current === null) throw new ConnectionNotFoundError();
      if (current.version !== input.expectedVersion) throw new ConnectionConflictError('version');
    },
    apply: async (tx) => {
      // The row under the lock: at the expected version its host and settings are the ones
      // checked above; its box and names are the latest, a token write included.
      const locked = current;
      if (locked === null) throw new ConnectionNotFoundError();
      const cleared = given
        .filter(([n, v]) => v === null && locked.secretNames.includes(n))
        .map(([n]) => n);
      const dropped = signedOut ? locked.secretNames.filter(isReservedSecret) : [];
      let box = locked.secretBox;
      let names = locked.secretNames;
      const ownerBefore = boxOwner(locked);
      if (
        set.length > 0 ||
        cleared.length > 0 ||
        dropped.length > 0 ||
        (locked.secretBox !== null && owner !== ownerBefore)
      ) {
        const kept = locked.secretNames.filter(
          (n) => !Object.hasOwn(secrets, n) && !dropped.includes(n),
        );
        let values: Record<string, string> = {};
        if (kept.length > 0 && locked.secretBox !== null) {
          try {
            // As this store sealed it: for the host and the settings the row holds.
            const opened = openSecrets(locked.tenantId, ownerBefore, locked.secretBox);
            values = Object.fromEntries(
              kept.filter((n) => Object.hasOwn(opened, n)).map((n) => [n, opened[n] as string]),
            );
          } catch (error) {
            if (error instanceof SecretsUnavailableError) {
              refuse([{ path: 'secrets', code: 'secrets_unavailable' }]);
            }
            throw error;
          }
        }
        for (const [name, value] of given) if (value !== null) values[name] = value;
        const derived = derivedIssues(def, values);
        if (derived.length > 0) refuse(derived);
        box = seal(locked.tenantId, owner, values);
        names = sortedKeys(values);
      }
      let oauthCleared = dropped.length > 0;
      try {
        const [updated] = await tx.query<{ version: number }>(
          `update tenant.integration_connections
              set name = $2, settings = $3::jsonb, host = $4, secret_box = $5::jsonb,
                  secret_names = $6::text[], status = $7, version = version + 1,
                  updated_at = now(), updated_by = $8::uuid
            where id = $1::uuid
            returning version`,
          [
            row.id,
            input.name ?? row.name,
            JSON.stringify(settings),
            host,
            box === null ? null : JSON.stringify(box),
            names,
            input.status ?? row.status,
            actor.userId,
          ],
        );
        if (signedOut) {
          // After the connection row (one lock order): the OAuth state goes with the tokens.
          const gone = await tx.query(
            `delete from tenant.integration_oauth where connection_id = $1::uuid
             returning connection_id`,
            [row.id],
          );
          oauthCleared ||= gone.length > 0;
        }
        return { version: Number(updated?.version), cleared, oauthCleared };
      } catch (error) {
        refuseTooLarge(error);
        throw error;
      }
    },
    audit: (result) => ({
      changed,
      settings: changedSettings(row.settings, settings),
      secretsSet: [...set].sort(),
      secretsCleared: [...result.cleared].sort(),
      ...(result.oauthCleared ? { oauthCleared: true } : {}),
    }),
    events: () => [{ topic: 'connection.update', payload: { connectionId: row.id } }],
  });
  return { version: done.version };
}

/**
 * Deletes a connection; its call records stay. The audit row and the event name the id in the
 * lower-case form every other row of the connection has, however the caller wrote it. `revoke` is
 * the outcome of the vendor's revoke (`oauth/revoke.ts`: `ok`, `none` or a code), kept in the audit
 * details; it never changes what is deleted.
 */
export async function removeConnection(
  db: TenantDb,
  actor: Actor,
  given: string,
  options: { revoke?: string } = {},
): Promise<void> {
  if (!UUID.test(given)) throw new ConnectionNotFoundError();
  const id = given.toLowerCase();
  await commitChange(db, {
    actor,
    action: 'connection.remove',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [gone] = await tx.query<{ key: string; connector: string }>(
        'delete from tenant.integration_connections where id = $1::uuid returning key, connector',
        [id],
      );
      if (gone === undefined) throw new ConnectionNotFoundError();
      // After the connection row (one lock order): no OAuth state outlives its connection.
      await tx.query('delete from tenant.integration_oauth where connection_id = $1::uuid', [id]);
      return gone;
    },
    audit: (gone) => ({
      key: gone.key,
      connector: gone.connector,
      ...(options.revoke !== undefined ? { revoke: options.revoke } : {}),
    }),
    events: () => [{ topic: 'connection.remove', payload: { connectionId: id } }],
  });
}

/** What `connections.list` shows of a connection: names of secrets, never a value or the box. */
export interface ConnectionSummary {
  id: string;
  key: string;
  name: string;
  connector: string;
  host: string;
  status: 'active' | 'disabled';
  version: number;
  secrets: { name: string; set: boolean }[];
  lastTest: { at: string; ok: boolean; code: string | null } | null;
  updatedAt: string;
}

/** The tenant's connections by key; never a name of `OAUTH_SECRET_NAMES`. */
export async function listConnections(db: TenantDb): Promise<ConnectionSummary[]> {
  const rows = await db.read((tx) =>
    tx.query<ConnectionSqlRow>(`${SELECT_CONNECTION} order by key`),
  );
  return rows.map(toConnection).map((c) => {
    const def = getConnector(c.connector);
    const all = (def ? def.secrets.map((s) => s.name) : [...c.secretNames].sort()).filter(
      (name) => !isReservedSecret(name),
    );
    return {
      id: c.id,
      key: c.key,
      name: c.name,
      connector: c.connector,
      host: c.host,
      status: c.status,
      version: c.version,
      secrets: all.map((name) => ({ name, set: c.secretNames.includes(name) })),
      lastTest:
        c.lastTestAt === null
          ? null
          : { at: c.lastTestAt.toISOString(), ok: c.lastTestOk === true, code: c.lastTestCode },
      updatedAt: c.updatedAt.toISOString(),
    };
  });
}

/** How many test calls of the connection were recorded in the last hour. */
export async function recentTestCount(db: TenantDb, id: string): Promise<number> {
  const [row] = await db.read((tx) =>
    tx.query<{ n: number }>(
      `select count(*)::int as n from tenant.connector_calls
        where connection_id = $1::uuid and source = 'test' and at > now() - interval '1 hour'`,
      [id],
    ),
  );
  return Number(row?.n ?? 0);
}

/** The outcome of a test call as `connections.test` answers it. */
export interface TestOutcome {
  ok: boolean;
  status?: number;
  code?: string;
  ms: number;
}

/** Stores the result of a test call on the connection, with its audit row and event. */
export async function recordTest(
  db: TenantDb,
  actor: Actor,
  id: string,
  outcome: TestOutcome,
): Promise<void> {
  await commitChange(db, {
    actor,
    action: 'connection.test',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query(
        `update tenant.integration_connections
            set last_test_at = now(), last_test_ok = $2, last_test_code = $3
          where id = $1::uuid returning id`,
        [id, outcome.ok, outcome.code ?? null],
      );
      if (rows.length === 0) throw new ConnectionNotFoundError();
    },
    audit: () => ({ ok: outcome.ok, status: outcome.status ?? null, code: outcome.code ?? null }),
    events: () => [{ topic: 'connection.test', payload: { connectionId: id } }],
  });
}

/** One call record as `connections.calls` shows it. */
export interface ConnectorCallSummary {
  id: string;
  at: string;
  source: string;
  method: string;
  path: string;
  status: number | null;
  code: string | null;
  ms: number;
}

const CURSOR_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function encodeCursor(at: string, id: string): string {
  return Buffer.from(`${at}|${id}`, 'utf8').toString('base64url');
}

/**
 * Whether the time of a cursor is a moment that exists: a cursor is text of the client, and the
 * database refuses month 13, 30 February or the year 0000 with an error of its own.
 */
function isInstant(at: string): boolean {
  if (!CURSOR_AT.test(at) || at.startsWith('0000')) return false;
  const toMillis = `${at.slice(0, 23)}Z`;
  const ms = Date.parse(toMillis);
  return !Number.isNaN(ms) && new Date(ms).toISOString() === toMillis;
}

function decodeCursor(cursor: string): { at: string; id: string } {
  const [at = '', id = '', ...rest] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (rest.length > 0 || !isInstant(at) || !UUID.test(id)) {
    return refuse([{ path: 'cursor', code: 'invalid_cursor' }]);
  }
  return { at, id };
}

/** The calls of a connection, newest first, paged over `(at, id)`; null for no such connection. */
export async function listCalls(
  db: TenantDb,
  id: string,
  page: { cursor?: string; limit?: number } = {},
): Promise<{ items: ConnectorCallSummary[]; nextCursor: string | null } | null> {
  const limit = Math.min(50, Math.max(1, page.limit ?? 20));
  const after = page.cursor === undefined ? null : decodeCursor(page.cursor);
  if ((await readConnection(db, id)) === null) return null;
  const rows = await db.read((tx) =>
    tx.query<{
      id: string;
      at: Date;
      at_text: string;
      source: string;
      method: string;
      path: string;
      status: number | null;
      error_code: string | null;
      duration_ms: number;
    }>(
      `select id::text, at,
              to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_text,
              source, method, path, status, error_code, duration_ms
         from tenant.connector_calls
        where connection_id = $1::uuid
          and ($2::timestamptz is null or (at, id) < ($2::timestamptz, $3::uuid))
        order by at desc, id desc
        limit $4::int`,
      [id, after?.at ?? null, after?.id ?? null, limit + 1],
    ),
  );
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items: items.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      source: r.source,
      method: r.method,
      path: r.path,
      status: r.status === null ? null : Number(r.status),
      code: r.error_code,
      ms: Number(r.duration_ms),
    })),
    nextCursor: rows.length > limit && last ? encodeCursor(last.at_text, last.id) : null,
  };
}
