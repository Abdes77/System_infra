// `signin` company sign-on: the verified domains (docs/design/part-12.md 2.17 and 4.3, step T12ES05)
// and the connections (2.16, 4.3; step T12ES06a) and the tokens of the directory feed (2.21, 4.3;
// step T12ES11), and the directory's groups with their map (2.22, 4.3; step T12ES13), at the end of
// this file.
// These procedures are merged into the `signin` namespace (`contract/index.ts`), so their paths
// are `signin.domainAdd`, `signin.domainCheck` and `signin.domainRemove`. These three need the grant
// `manageMembers` and a sign-in no older than 15 minutes (`SIGNIN_REQUIRED`, `reason: 'fresh'`).
// Verified domains serve both company sign-on and SCIM, so the tenant needs the feature
// `signin.sso` or `signin.scim`: a procedure's `meta.feature` names one key only, so the meta
// names `core` and the handler answers `NOT_FOUND` for a tenant holding neither. A saved sign-in rule
// may go on relying on what is saved here (J-3), so `domainCheck`, `domainRemove`, `ssoList` and
// `ssoRemove` also answer a tenant without the keys that still has a connection or a domain;
// `domainAdd` and `ssoSave` do not.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const change = {
  scope: 'tenant',
  grant: 'manageMembers',
  feature: 'core',
  effect: 'change',
} as const;

const domainInput = z.object({ domain: z.string() });

/** The DNS record the tenant creates to prove it owns a domain. */
export const ssoDomainRecordSchema = z.object({
  type: z.literal('TXT'),
  name: z.string(),
  value: z.string(),
});

const sso = { scope: 'tenant', grant: 'manageMembers', feature: 'signin.sso' } as const;

const scim = { scope: 'tenant', grant: 'manageMembers', feature: 'signin.scim' } as const;

/** A token of the directory feed as the list shows it. No field holds the token or its hash. */
export const scimTokenSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  createdBy: z.string().nullable(),
  /** Moves at most once a minute. */
  lastUsedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
});

/** What a directory group gives its members: a role, an org unit or a user group of the tenant. */
export const directoryMapEntrySchema = z.object({
  groupId: z.string(),
  targetKind: z.enum(['role', 'org_unit', 'user_group']),
  targetId: z.string(),
});
const directoryMap = z.object({ entries: z.array(directoryMapEntrySchema) });

export const ssoProtocolSchema = z.enum(['oidc', 'saml']);
/** Only an `active` connection opens the workspace. */
export const ssoStatusSchema = z.enum(['draft', 'active', 'disabled']);

const samlSchema = z.object({
  /** The entity id of the identity provider. */
  entityId: z.string(),
  /** Where the identity provider takes a sign-in request (`https`). */
  ssoUrl: z.string(),
  /** The identity provider's signing certificates, PEM, one per entry (two while it rotates). */
  certificates: z.array(z.string()),
});

/**
 * Whose people can have an account behind an OpenID Connect issuer, as far as its address says:
 * `google` (the claim `hd` decides), `shared` (anybody), `own` (one organisation's own), `unknown`.
 */
export const oidcIssuerKindSchema = z.enum(['google', 'shared', 'own', 'unknown']);

/** A connection to an identity provider. No answer holds a client secret, sealed or open. */
export const ssoConnectionSchema = z.object({
  id: z.string(),
  protocol: ssoProtocolSchema,
  name: z.string(),
  status: ssoStatusSchema,
  oidc: z
    .object({
      issuer: z.string(),
      clientId: z.string(),
      hasClientSecret: z.boolean(),
      /** The administrator's statement: only people of the company can sign in through the application. */
      companyOnly: z.boolean(),
      /** Without that statement; it is asked for where this is `unknown`. */
      issuerKind: oidcIssuerKindSchema,
    })
    .nullable(),
  saml: samlSchema.nullable(),
  /** The claims taken from another name than the default; the keys are `email`, `name`, `groups`. */
  claimMap: z.record(z.string(), z.string()),
  /** Whether a verified person who is no member becomes one at the first sign-on. */
  jit: z.boolean(),
  /** The roles such a person gets. */
  defaultRoleIds: z.array(z.string()),
  version: z.number().int(),
  /** The address to register at the identity provider, one per host of the workspace. */
  callbackUrls: z.array(z.string()),
  /** The service provider metadata of a SAML connection, one per host; none for OIDC. */
  metadataUrls: z.array(z.string()),
});

export const signinCompany = {
  /**
   * Adds a domain the company claims for its people and returns the TXT record that proves it
   * (`verifiedAt` null until `domainCheck` finds it). `VALIDATION` (path `domain`) with the issue
   * codes `invalid_domain`, `platform_domain`, `tenant_domain`, `too_many_domains` (20) and
   * `duplicate`; `SIGNIN_REQUIRED` (`reason: 'fresh'`) for a sign-in older than 15 minutes;
   * `NOT_FOUND` for a tenant with neither `signin.sso` nor `signin.scim`.
   */
  domainAdd: procedure(change)
    .input(domainInput)
    .output(
      z.object({
        domain: z.string(),
        record: ssoDomainRecordSchema,
        verifiedAt: z.string().nullable(),
      }),
    ),
  /**
   * Looks for the TXT record of a domain of the tenant and, when it is there, sets `verifiedAt`.
   * `found` says whether the record was there now; a failed lookup counts as not found.
   * `NOT_FOUND` for a domain the tenant does not have.
   */
  domainCheck: procedure(change)
    .input(domainInput)
    .output(
      z.object({
        domain: z.string(),
        verifiedAt: z.string().nullable(),
        found: z.boolean(),
      }),
    ),
  /** Removes a domain of the tenant; `NOT_FOUND` for a domain the tenant does not have. */
  domainRemove: procedure(change)
    .input(domainInput)
    .output(z.object({ domain: z.string() })),
  /**
   * The connections (oldest first), the verified and unverified domains with the record that proves
   * each, the hosts of the workspace (its own and its active custom domains) and the base
   * addresses of the directory feed (SCIM). `editable`: the tenant holds `signin.sso`, so
   * `ssoSave` answers. `NOT_FOUND` without the key and with nothing saved.
   */
  ssoList: procedure({ ...change, effect: 'read' }).output(
    z.object({
      editable: z.boolean(),
      connections: z.array(ssoConnectionSchema),
      domains: z.array(
        z.object({
          domain: z.string(),
          record: ssoDomainRecordSchema,
          verifiedAt: z.string().nullable(),
          lastCheckedAt: z.string().nullable(),
        }),
      ),
      hosts: z.array(z.string()),
      scimBaseUrls: z.array(z.string()),
    }),
  ),
  /**
   * Creates (no `id`) or changes (`id` and `version`) a connection; on a change an omitted part
   * keeps what is stored, the part of the other protocol is not read. `SIGNIN_REQUIRED`
   * (`reason: 'fresh'`) for a sign-in older than 15 minutes, `FORBIDDEN` for a support session,
   * `NOT_FOUND` for an unknown `id`, `CONFLICT` for a stale `version`, `VALIDATION` with the issue codes `version_required`,
   * `name`, `protocol_fixed`, `oidc_issuer_https`, `oidc_client_id`, `oidc_client_secret` (missing
   * on a new connection, or on a change that moves the issuer to another host), `saml_sso_url_https`,
   * `saml_entity_id`, `saml_certificate_invalid`, `too_many_certificates` (more than ten), `claim_map_key`, `secret_key_missing`,
   * `oidc_discovery_failed` (saved `active` only), `oidc_issuer_shared` (path `oidc.companyOnly`: the
   * statement for an issuer where anybody can have an account), and those of `members.setRoles` for the
   * default roles (path `roleIds`: `unknown_role`, `portal_role`, `out_of_range`; path `roleIds.<role id>`:
   * `exceeds_own_rights`, a role the caller does not cover). A change of the issuer, the
   * client id or any SAML setting unlinks everybody from the connection; that, and every way out
   * of `active`, ends the workspace's sessions made through single sign-on.
   */
  ssoSave: procedure({ ...sso, effect: 'change' })
    .input(
      z.object({
        id: z.string().optional(),
        version: z.number().int().optional(),
        protocol: ssoProtocolSchema,
        name: z.string(),
        status: ssoStatusSchema,
        oidc: z
          .object({
            issuer: z.string(),
            clientId: z.string(),
            /** Absent on a change: the stored one stays. */
            clientSecret: z.string().optional(),
            /**
             * Only people of the company can sign in through this application. Absent on a change: what
             * was said stays while the issuer and the client id stay, else it is taken back.
             */
            companyOnly: z.boolean().optional(),
          })
          .optional(),
        saml: samlSchema.optional(),
        claimMap: z.record(z.string(), z.string()).optional(),
        jit: z.boolean().optional(),
        defaultRoleIds: z.array(z.string()).optional(),
      }),
    )
    .output(ssoConnectionSchema),
  /**
   * Removes a connection and unlinks everybody from it; one that was active also ends the
   * workspace's sessions made through single sign-on. `NOT_FOUND` for an unknown `id`,
   * `SIGNIN_REQUIRED` as for `ssoSave`.
   */
  ssoRemove: procedure(change)
    .input(z.object({ id: z.string() }))
    .output(z.object({ id: z.string() })),
  /** The tokens of the directory feed (SCIM), the revoked ones included, oldest first. */
  scimTokens: procedure({ ...scim, effect: 'read' }).output(
    z.object({ tokens: z.array(scimTokenSchema) }),
  ),
  /**
   * Makes a token for the directory and returns it, this once: only its hash is stored.
   * `VALIDATION` (path `name`) with the issue codes `name` (1 to 100 characters) and
   * `too_many_tokens` (two are not revoked), and (path `roleIds.<role id>`) `exceeds_own_rights` for
   * a role of the map the caller does not cover: the directory says who gets it; `SIGNIN_REQUIRED` (`reason: 'fresh'`) for a sign-in
   * older than 15 minutes; `FORBIDDEN` for a support session.
   */
  scimTokenCreate: procedure({ ...scim, effect: 'change' })
    .input(z.object({ name: z.string() }))
    .output(z.object({ id: z.string(), name: z.string(), token: z.string() })),
  /**
   * Revokes a token for good; one already revoked answers its first time. `NOT_FOUND` for an
   * unknown `id`, `SIGNIN_REQUIRED` as for `scimTokenCreate`.
   */
  scimTokenRevoke: procedure({ ...scim, effect: 'change' })
    .input(z.object({ id: z.string() }))
    .output(z.object({ id: z.string(), revokedAt: z.string() })),
  /** The groups of the company's directory (SCIM) with the number of their members, by name. */
  directoryGroups: procedure({ ...scim, effect: 'read' }).output(
    z.object({
      groups: z.array(
        z.object({
          id: z.string(),
          displayName: z.string(),
          externalId: z.string().nullable(),
          members: z.number().int(),
        }),
      ),
    }),
  ),
  /**
   * What the directory's groups give their members. An entry stays when the directory deletes its
   * group: the kind is still decided by the directory until the map is changed here.
   */
  directoryMapGet: procedure({ ...scim, effect: 'read' }).output(directoryMap),
  /**
   * Replaces the whole map, answers it as stored, and gives every member the directory manages
   * exactly the targets of their groups, for each kind the map names. A kind it does not name (any
   * more) is left as it is. The same map again finishes what a failure left. `VALIDATION` with the
   * issue codes `too_many` (path `entries`, more than 500), `unknown_group`
   * (`entries.<i>.groupId`), `unknown_target` (`entries.<i>.targetId`: a role the workspace does not
   * define, an org unit or user group it does not have or has archived), and those of
   * `members.setRoles` for the roles of one directory group (path `roleIds`: `portal_role`, `out_of_range`) and for
   * each role the new map gives or takes (path `roleIds.<role id>`: `exceeds_own_rights`; the first
   * map that names a role takes every role the managed members hold);
   * `SIGNIN_REQUIRED` as for `scimTokenCreate`.
   */
  directoryMapSet: procedure({ ...scim, effect: 'change' })
    .input(directoryMap)
    .output(directoryMap),
};
