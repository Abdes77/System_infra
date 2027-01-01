// The single sign-on connections of a tenant (docs/design/part-12.md 2.16, 3.2
// `tenant.sso_connections`, 4.3 and 4.4; step T12ES06a): the rules, the store and what a change
// means for the people already signed in. The procedures are `../procedures/signin-sso.ts`.
//
// Every write is one `commitChange`. Beside its own event (`sso.connection.save`,
// `sso.connection.remove`) a write gives:
// - `sso.connection.disabled` when an active connection stops being active (draft, disabled or
//   removed) and at every identity-defining change; its outbox handler (`../cron.ts`) ends the
//   tenant's sessions made through single sign-on;
// - `sso.connection.activated` when a connection becomes active.
//
// An identity-defining change (OIDC issuer or client id; SAML entity id, sign-on address or
// certificates) also deletes the connection's `sso_identities` and `sso_link_codes` in the same
// transaction: a subject of the old identity provider never opens an identity at the new one.
//
// The OIDC client secret is a box sealed for the tenant and the connection (`./secrets.ts`). It is
// only ever in `SsoConnection.oidc.clientSecret`; `connectionView` and the audit detail say at
// most that there is one. A stored secret never follows a connection to an issuer on another host.

import { createHash, X509Certificate } from 'node:crypto';
import {
  type Actor,
  commitChange,
  type Json,
  type OutboxEvent,
  platformApi,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { parseUrl } from '@erp/egress';
import type { SecretBox } from '../connectors/secret-box.ts';
import { domainOf, isHostname, tenantDomain } from '../domain.ts';
import { discoveryWorks } from './fetch.ts';
import { issuerKind } from './issuer.ts';
import { sealClientSecret, secretKeyIssue } from './secrets.ts';

const SSO_CONNECTION_DISABLED = 'sso.connection.disabled';
const SSO_CONNECTION_ACTIVATED = 'sso.connection.activated';
/** The method of a session made through single sign-on. */
export const SSO_METHOD = 'sso';

export type SsoProtocolName = 'oidc' | 'saml';
export type SsoStatus = 'draft' | 'active' | 'disabled';

/** The claims a connection may take from another name than the default. */
export const CLAIM_KEYS = ['email', 'name', 'groups'] as const;
export type ClaimMap = Partial<Record<(typeof CLAIM_KEYS)[number], string>>;

/** Each answer of the provider is checked against every certificate until one fits. */
const MAX_CERTIFICATES = 10;
const NAME_MAX = 100;

/** A stored connection. `oidc.clientSecret` is the sealed box: for `openClientSecret` only. */
export interface SsoConnection {
  id: string;
  protocol: SsoProtocolName;
  name: string;
  status: SsoStatus;
  oidc: {
    issuer: string;
    clientId: string;
    clientSecret: SecretBox | null;
    /** The administrator's statement: only people of the company can sign in through the application. */
    companyOnly: boolean;
  } | null;
  saml: { entityId: string; ssoUrl: string; certificates: string[] } | null;
  claimMap: ClaimMap;
  jit: boolean;
  defaultRoleIds: string[];
  version: number;
}

/** What `signin.ssoSave` takes. On an update, an omitted part keeps what is stored. */
export interface SaveSsoConnection {
  id?: string | undefined;
  version?: number | undefined;
  protocol: SsoProtocolName;
  name: string;
  status: SsoStatus;
  oidc?:
    | {
        issuer: string;
        clientId: string;
        clientSecret?: string | undefined;
        companyOnly?: boolean | undefined;
      }
    | undefined;
  saml?: { entityId: string; ssoUrl: string; certificates: string[] } | undefined;
  claimMap?: Record<string, string> | undefined;
  jit?: boolean | undefined;
  defaultRoleIds?: string[] | undefined;
}

/** A save the rules refuse; nothing was stored. */
export class SsoConnectionRefused extends Error {
  constructor(readonly issues: ValidationIssue[]) {
    super(`sso connection refused: ${issues.map((i) => i.code).join(', ')}`);
    this.name = 'SsoConnectionRefused';
  }
}
/** The tenant has no such connection. */
export class SsoConnectionNotFound extends Error {}
/** The version the caller read is no longer the stored one. */
export class SsoConnectionStale extends Error {}

// ---------- reading ----------

type Row = {
  id: string;
  protocol: SsoProtocolName;
  name: string;
  status: SsoStatus;
  oidc_issuer: string | null;
  oidc_client_id: string | null;
  oidc_client_secret: SecretBox | null;
  oidc_company_only: boolean;
  saml_entity_id: string | null;
  saml_sso_url: string | null;
  saml_certificates: string[] | null;
  claim_map: ClaimMap;
  jit: boolean;
  default_role_ids: string[];
  version: number;
};

const COLUMNS = `id::text as id, protocol, name, status, oidc_issuer, oidc_client_id,
  oidc_client_secret, oidc_company_only, saml_entity_id, saml_sso_url, saml_certificates, claim_map,
  jit, default_role_ids::text[] as default_role_ids, version`;

const fromRow = (r: Row): SsoConnection => ({
  id: r.id,
  protocol: r.protocol,
  name: r.name,
  status: r.status,
  oidc:
    r.protocol === 'oidc'
      ? {
          issuer: r.oidc_issuer ?? '',
          clientId: r.oidc_client_id ?? '',
          clientSecret: r.oidc_client_secret,
          companyOnly: r.oidc_company_only,
        }
      : null,
  saml:
    r.protocol === 'saml'
      ? {
          entityId: r.saml_entity_id ?? '',
          ssoUrl: r.saml_sso_url ?? '',
          certificates: r.saml_certificates ?? [],
        }
      : null,
  claimMap: r.claim_map,
  jit: r.jit,
  defaultRoleIds: r.default_role_ids,
  version: r.version,
});

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function readOne(
  tx: TenantReadTx | TenantWriteTx,
  id: string,
  lock: '' | 'for update' | 'for share' = '',
): Promise<SsoConnection | null> {
  const [row] = await tx.query<Row>(
    `select ${COLUMNS} from tenant.sso_connections
      where tenant_id = $1::uuid and id = $2::uuid ${lock}`,
    [tx.tenantId, id],
  );
  return row ? fromRow(row) : null;
}

/** One connection of the tenant, whatever its status, or null (also for an id that is none). */
export async function getConnection(db: TenantDb, id: string): Promise<SsoConnection | null> {
  if (!UUID.test(id)) return null;
  return db.read((tx) => readOne(tx, id));
}

/** The connection a sign-in began with: its id, and its version then (left out: any version). */
export interface SignInConnection {
  id: string;
  version?: number | undefined;
}

/**
 * The connection while a sign-in that began with it may go on: it is active and still at that
 * version; else null. In a write transaction the row is locked (shared, so sign-ins do not wait for
 * each other): a save or a removal of the connection, which takes the row for itself first and then
 * deletes the identities and link codes, comes wholly before what the caller writes (then this
 * answers null) or wholly after it (then it deletes what the caller wrote).
 */
export async function openConnection(
  tx: TenantReadTx | TenantWriteTx,
  began: SignInConnection,
  lock: '' | 'for share' = '',
): Promise<SsoConnection | null> {
  const now = await readOne(tx, began.id, lock);
  if (now?.status !== 'active') return null;
  return began.version === undefined || now.version === began.version ? now : null;
}

const listWhere = (db: TenantDb, where: string): Promise<SsoConnection[]> =>
  db.read(async (tx) =>
    (
      await tx.query<Row>(
        `select ${COLUMNS} from tenant.sso_connections
          where tenant_id = $1::uuid ${where} order by created_at, id`,
        [tx.tenantId],
      )
    ).map(fromRow),
  );

/** The tenant's connections, oldest first. */
export const listSsoConnections = (db: TenantDb): Promise<SsoConnection[]> => listWhere(db, '');

/** The tenant's active connections, oldest first. */
export const activeConnections = (db: TenantDb): Promise<SsoConnection[]> =>
  listWhere(db, `and status = 'active'`);

/** The hosts the tenant is served on: its workspace host, then its active custom domains. */
export async function activeHosts(tenantId: string): Promise<string[]> {
  const api = platformApi();
  const [info, custom] = await Promise.all([
    api.email_tenant_info(tenantId),
    api.domain_list(tenantId),
  ]);
  const base = tenantDomain();
  const own = base === '' ? [] : [`${info.subdomain.toLowerCase()}.${base}`];
  const domains = custom.filter((d) => d.status === 'active').map((d) => domainOf(d.hostname));
  return [...new Set([...own, ...domains.sort()])];
}

/**
 * A connection as a tenant admin sees it: whether there is a client secret, never the secret.
 * `issuerKind` is what the issuer is without the administrator's statement, so that the page can ask
 * for it (`unknown`), or show it, whether it was made or not.
 */
export function connectionView(
  c: SsoConnection,
  hosts: readonly string[],
  verifiedDomains: readonly string[],
) {
  // OpenID Connect: an address per connection (./oidc.ts, the mix-up attack).
  const callback = c.protocol === 'oidc' ? `/api/sso/oidc/callback/${c.id}` : '/api/sso/saml/acs';
  return {
    id: c.id,
    protocol: c.protocol,
    name: c.name,
    status: c.status,
    oidc: c.oidc && {
      issuer: c.oidc.issuer,
      clientId: c.oidc.clientId,
      hasClientSecret: c.oidc.clientSecret !== null,
      companyOnly: c.oidc.companyOnly,
      issuerKind: issuerKind(c.oidc.issuer, { verifiedDomains }),
    },
    saml: c.saml && {
      entityId: c.saml.entityId,
      ssoUrl: c.saml.ssoUrl,
      certificates: [...c.saml.certificates],
    },
    claimMap: { ...c.claimMap },
    jit: c.jit,
    defaultRoleIds: [...c.defaultRoleIds],
    version: c.version,
    callbackUrls: hosts.map((host) => `https://${host}${callback}`),
    metadataUrls:
      c.protocol === 'saml'
        ? hosts.map((host) => `https://${host}/api/sso/saml/metadata/${c.id}`)
        : [],
  };
}

/** The base addresses of the directory feed (SCIM) of the tenant. */
export const scimBaseUrls = (hosts: readonly string[]): string[] =>
  hosts.map((host) => `https://${host}/api/scim/v2`);

// ---------- the rules ----------

/** Text that can be stored: not empty, without control characters and lone surrogates. */
export const isText = (value: string): boolean => value !== '' && !/[\p{Cc}\p{Cs}]/u.test(value);

/** An `https` address with a hostname and without user info, or null. */
function httpsUrl(value: string): URL | null {
  const url = isText(value) ? parseUrl(value) : null;
  if (url === null) return null;
  const plain = url.protocol === 'https:' && url.username === '' && url.password === '';
  return plain && isHostname(url.hostname) ? url : null;
}

/** An issuer is an `https` address without a query or a fragment (OpenID Connect Core 1.2). */
function issuerUrl(value: string): URL | null {
  const url = httpsUrl(value);
  return url && !value.includes('?') && !value.includes('#') ? url : null;
}

/**
 * The certificate in its one written form (PEM), or null when the text is not exactly one
 * certificate: a second block (another certificate, a private key) would be dropped unseen.
 */
function certificateOf(pem: string): string | null {
  if (pem.split('-----BEGIN ').length !== 2) return null;
  try {
    return new X509Certificate(pem.trim()).toString();
  } catch {
    return null;
  }
}

/** What the input asks for, on top of what is stored; the client secret stays apart. */
type Wanted = Omit<SsoConnection, 'id' | 'version' | 'oidc'> & {
  oidc: { issuer: string; clientId: string; companyOnly: boolean } | null;
};

/** The connection as it will be, and every rule the input breaks that needs no outgoing call. */
function wantedOf(
  input: SaveSsoConnection,
  stored: SsoConnection | null,
): { wanted: Wanted; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const refuse = (path: string, code: string) => issues.push({ path, code });

  const name = input.name.trim();
  if (!isText(name) || [...name].length > NAME_MAX) refuse('name', 'name');

  let oidc: Wanted['oidc'] = null;
  let saml: Wanted['saml'] = null;
  if (input.protocol === 'oidc') {
    const issuer = (input.oidc?.issuer ?? stored?.oidc?.issuer ?? '').trim();
    const clientId = (input.oidc?.clientId ?? stored?.oidc?.clientId ?? '').trim();
    const url = issuerUrl(issuer);
    if (!url) refuse('oidc.issuer', 'oidc_issuer_https');
    if (!isText(clientId)) refuse('oidc.clientId', 'oidc_client_id');
    const given = input.oidc?.clientSecret;
    // The stored secret stays only while the issuer stays on its host: sent to another host it
    // would be told to whoever runs that host (as for the connectors and the mail channels).
    const kept =
      stored?.oidc != null &&
      stored.oidc.clientSecret !== null &&
      (url === null || url.host === issuerUrl(stored.oidc.issuer)?.host);
    if (given === undefined ? !kept : given.trim() === '') {
      refuse('oidc.clientSecret', 'oidc_client_secret');
    }
    // The statement speaks of this application at this issuer: it does not follow a change of either.
    const said = input.oidc?.companyOnly;
    const same = stored?.oidc?.issuer === issuer && stored.oidc.clientId === clientId;
    const kind = issuerKind(issuer, { verifiedDomains: [] });
    const open = kind === 'google' || kind === 'shared';
    if (said === true && open) refuse('oidc.companyOnly', 'oidc_issuer_shared');
    const companyOnly = !open && (said ?? (same && stored?.oidc?.companyOnly === true));
    oidc = { issuer, clientId, companyOnly };
  } else {
    const entityId = (input.saml?.entityId ?? stored?.saml?.entityId ?? '').trim();
    const ssoUrl = (input.saml?.ssoUrl ?? stored?.saml?.ssoUrl ?? '').trim();
    const pems = input.saml?.certificates ?? stored?.saml?.certificates ?? [];
    const certificates = pems.map(certificateOf);
    if (!isText(entityId)) refuse('saml.entityId', 'saml_entity_id');
    if (!httpsUrl(ssoUrl)) refuse('saml.ssoUrl', 'saml_sso_url_https');
    if (certificates.length === 0 || certificates.includes(null)) {
      refuse('saml.certificates', 'saml_certificate_invalid');
    } else if (certificates.length > MAX_CERTIFICATES) {
      refuse('saml.certificates', 'too_many_certificates');
    }
    saml = {
      entityId,
      ssoUrl,
      certificates: [...new Set(certificates.filter((c): c is string => c !== null))],
    };
  }

  const claimMap: ClaimMap = {};
  for (const [key, value] of Object.entries(input.claimMap ?? stored?.claimMap ?? {})) {
    const known = CLAIM_KEYS.find((k) => k === key);
    if (!known || !isText(value.trim())) {
      refuse('claimMap', 'claim_map_key');
      break;
    }
    claimMap[known] = value.trim();
  }

  return {
    wanted: {
      protocol: input.protocol,
      name,
      status: input.status,
      oidc,
      saml,
      claimMap,
      jit: input.jit ?? stored?.jit ?? true,
      defaultRoleIds: input.defaultRoleIds ?? stored?.defaultRoleIds ?? [],
    },
    issues,
  };
}

/**
 * What makes a subject of this connection who they are: a change of it unlinks everybody. The
 * statement `companyOnly` is no part of it.
 */
const identityOf = (c: Pick<Wanted, 'protocol' | 'oidc' | 'saml'>): string =>
  JSON.stringify([
    c.protocol,
    c.oidc && [c.oidc.issuer, c.oidc.clientId],
    c.saml && [c.saml.entityId, c.saml.ssoUrl, [...c.saml.certificates].sort()],
  ]);

// ---------- writing ----------

/** The connection as the audit log keeps it: no secret, certificates by their SHA-256. */
const auditView = (c: Wanted): Json => ({
  protocol: c.protocol,
  name: c.name,
  status: c.status,
  oidc: c.oidc && {
    issuer: c.oidc.issuer,
    clientId: c.oidc.clientId,
    companyOnly: c.oidc.companyOnly,
  },
  saml: c.saml && {
    entityId: c.saml.entityId,
    ssoUrl: c.saml.ssoUrl,
    certificates: c.saml.certificates.map((pem) => createHash('sha256').update(pem).digest('hex')),
  },
  claimMap: { ...c.claimMap },
  jit: c.jit,
  defaultRoleIds: [...c.defaultRoleIds],
});

/** Deletes every identity and link code of a connection; how many of each there were. */
async function unlinkAll(
  tx: TenantWriteTx,
  id: string,
): Promise<{ identities: number; linkCodes: number }> {
  const [identities, codes] = [
    await tx.query(
      `delete from tenant.sso_identities
        where tenant_id = $1::uuid and connection_id = $2::uuid returning 1`,
      [tx.tenantId, id],
    ),
    await tx.query(
      `delete from tenant.sso_link_codes
        where tenant_id = $1::uuid and connection_id = $2::uuid returning 1`,
      [tx.tenantId, id],
    ),
  ];
  return { identities: identities.length, linkCodes: codes.length };
}

const connectionEvent = (topic: string, connectionId: string): OutboxEvent => ({
  topic,
  payload: { connectionId },
});

/**
 * Creates (no `id`) or updates (`id` and `version`) a connection. `checkRoles` is the check of
 * `members.setRoles` (it throws, or answers the distinct ids): it is asked for the role ids given,
 * and for the stored ones when the connection is saved active. It is asked twice: before the
 * provider is called, and with `tx` in the transaction that writes, because that call takes seconds
 * in which a role or the caller's rights may change; the second answer decides. Throws `SsoConnectionNotFound`,
 * `SsoConnectionStale`, `SsoConnectionRefused`; then nothing is stored.
 */
export async function saveSsoConnection(
  db: TenantDb,
  actor: Actor,
  input: SaveSsoConnection,
  checkRoles: (roleIds: readonly string[], tx?: TenantWriteTx) => string[] | Promise<string[]>,
): Promise<SsoConnection> {
  const stored = input.id === undefined ? null : await getConnection(db, input.id);
  if (input.id !== undefined) {
    if (!stored) throw new SsoConnectionNotFound();
    if (input.version === undefined) {
      throw new SsoConnectionRefused([{ path: 'version', code: 'version_required' }]);
    }
    if (stored.version !== input.version) throw new SsoConnectionStale();
  }
  if (stored && stored.protocol !== input.protocol) {
    throw new SsoConnectionRefused([{ path: 'protocol', code: 'protocol_fixed' }]);
  }
  const { wanted, issues } = wantedOf(input, stored);
  if (issues.length > 0) throw new SsoConnectionRefused(issues);
  // Switching a connection off never fails because a role it named is gone.
  const givesRoles = input.defaultRoleIds !== undefined || wanted.status === 'active';
  if (givesRoles) wanted.defaultRoleIds = await checkRoles(wanted.defaultRoleIds);
  const id = stored?.id ?? newId();
  // Sealed before the outgoing call and outside the transaction: without keys nothing is done.
  const secret = input.protocol === 'oidc' ? input.oidc?.clientSecret : undefined;
  let box = stored?.oidc?.clientSecret ?? null;
  if (secret !== undefined) {
    try {
      box = sealClientSecret(db.tenantId, id, secret);
    } catch (error) {
      const issue = secretKeyIssue(error);
      if (issue) throw new SsoConnectionRefused([issue]);
      throw error;
    }
  }
  if (
    wanted.status === 'active' &&
    wanted.oidc &&
    !(await discoveryWorks(wanted.oidc.issuer, wanted.oidc.clientId))
  ) {
    throw new SsoConnectionRefused([{ path: 'oidc.issuer', code: 'oidc_discovery_failed' }]);
  }

  const result = await commitChange(db, {
    actor,
    action: 'sso.connection.save',
    object: { kind: 'sso_connection', id },
    authorize: async (tx) => {
      if (givesRoles) await checkRoles(wanted.defaultRoleIds, tx);
    },
    validate: async () => {},
    apply: async (tx) => {
      // The row under the lock: at the caller's version it is the one the rules were checked on.
      const before = stored ? await readOne(tx, id, 'for update') : null;
      if (stored && !before) throw new SsoConnectionNotFound();
      if (before && before.version !== input.version) throw new SsoConnectionStale();
      const values = [
        tx.tenantId,
        id,
        wanted.name,
        wanted.status,
        wanted.oidc?.issuer ?? null,
        wanted.oidc?.clientId ?? null,
        wanted.oidc && box ? JSON.stringify(box) : null,
        wanted.saml?.entityId ?? null,
        wanted.saml?.ssoUrl ?? null,
        wanted.saml?.certificates ?? null,
        JSON.stringify(wanted.claimMap),
        wanted.jit,
        wanted.defaultRoleIds,
        wanted.oidc?.companyOnly ?? false,
      ];
      const [row] = before
        ? await tx.query<Row>(
            `update tenant.sso_connections
                set name = $3, status = $4, oidc_issuer = $5, oidc_client_id = $6,
                    oidc_client_secret = $7::jsonb, saml_entity_id = $8, saml_sso_url = $9,
                    saml_certificates = $10::text[], claim_map = $11::jsonb, jit = $12,
                    default_role_ids = $13::uuid[], oidc_company_only = $14, version = version + 1, updated_at = now()
              where tenant_id = $1::uuid and id = $2::uuid
              returning ${COLUMNS}`,
            values,
          )
        : await tx.query<Row>(
            `insert into tenant.sso_connections
               (tenant_id, id, name, status, oidc_issuer, oidc_client_id, oidc_client_secret,
                saml_entity_id, saml_sso_url, saml_certificates, claim_map, jit,
                default_role_ids, oidc_company_only, protocol)
             values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::jsonb, $8, $9, $10::text[],
                     $11::jsonb, $12, $13::uuid[], $14, $15)
             returning ${COLUMNS}`,
            [...values, wanted.protocol],
          );
      if (!row) throw new SsoConnectionNotFound();
      const identityChanged = before !== null && identityOf(before) !== identityOf(wanted);
      const removed = identityChanged ? await unlinkAll(tx, id) : { identities: 0, linkCodes: 0 };
      return { before, after: fromRow(row), identityChanged, removed };
    },
    audit: (r) => ({
      old: r.before && auditView(r.before),
      new: auditView(r.after),
      clientSecretSet: secret !== undefined,
      identityChanged: r.identityChanged,
      identitiesRemoved: r.removed.identities,
      linkCodesRemoved: r.removed.linkCodes,
    }),
    events: (r) => {
      const was = r.before?.status === 'active';
      const is = r.after.status === 'active';
      return [
        connectionEvent('sso.connection.save', id),
        ...((was && !is) || r.identityChanged
          ? [connectionEvent(SSO_CONNECTION_DISABLED, id)]
          : []),
        ...(!was && is ? [connectionEvent(SSO_CONNECTION_ACTIVATED, id)] : []),
      ];
    },
  });
  return result.after;
}

/** Removes a connection with its identities and link codes; `SsoConnectionNotFound` for none. */
export async function removeSsoConnection(
  db: TenantDb,
  actor: Actor,
  connectionId: string,
): Promise<void> {
  if (!UUID.test(connectionId)) throw new SsoConnectionNotFound();
  // As the database writes it: the audit row and the events name the id the connection was saved under.
  const id = connectionId.toLowerCase();
  await commitChange(db, {
    actor,
    action: 'sso.connection.remove',
    object: { kind: 'sso_connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const before = await readOne(tx, id, 'for update');
      if (!before) throw new SsoConnectionNotFound();
      await tx.query(
        'delete from tenant.sso_connections where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, id],
      );
      return { before, removed: await unlinkAll(tx, id) };
    },
    audit: (r) => ({
      old: auditView(r.before),
      identitiesRemoved: r.removed.identities,
      linkCodesRemoved: r.removed.linkCodes,
    }),
    events: (r) => [
      connectionEvent('sso.connection.remove', id),
      ...(r.before.status === 'active' ? [connectionEvent(SSO_CONNECTION_DISABLED, id)] : []),
    ],
  });
}
