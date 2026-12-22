// tools/idp-mock/directory.mjs: a SCIM 2.0 client that replays a directory file against a SCIM
// server (docs/design/part-12.md sections 2.21 and 8), the way Microsoft Entra ID and Okta
// provision a tenant, so the SCIM server is tested with no outside account.
//
//   node tools/idp-mock/directory.mjs --base <https://host/api/scim/v2> --token <t> --file <json>
//        [--remove deactivate|delete] [--style entra|okta]
//
// It makes the SCIM server match the file: users created (`POST /Users`), changed (`PATCH`),
// users the file no longer lists deactivated (default) or deleted, groups created with their
// members, members added and removed by `PATCH`, groups the file no longer lists deleted.
// Order: users created and changed, groups, groups removed, users removed.
//
// The file: { "users": [{ userName, givenName?, familyName?, displayName?, email?, externalId?,
// active? (default true) }], "groups": [{ displayName, externalId?, members: [userName, ...] }] }
// (`fixtures/directory.sample.json`). Users are matched by `userName` (case-insensitive), then by
// `externalId`; groups by `displayName`.
//
// Bodies use the attributes Entra ID and Okta send: `userName`, `name.givenName`, `name.familyName`,
// `displayName`, `emails[{value,primary,type}]`, `externalId`, `active`; groups `displayName`,
// `members[{value}]`. `--style entra` (default) patches one operation per attribute with a path and
// capitalised `op` (`{"op":"Replace","path":"active","value":"False"}`, Entra's string booleans);
// `--style okta` patches one lower-case operation whose value holds the changed attributes
// (`{"op":"replace","value":{"active":false}}`).
//
// `replayDirectory({ baseUrl, token, directory, remove, style, fetch })` answers the list of
// requests made: `{ method, path, status, body? }` (`path` is relative to `baseUrl`, `body` the
// JSON sent). It never throws for an HTTP status; it throws only for a file or a response it
// cannot read. `fetch` defaults to the global one; a server test passes one that calls the app in
// process.

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STYLES = ['entra', 'okta'];
export const REMOVE_MODES = ['deactivate', 'delete'];

const USER_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:User';
const GROUP_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:Group';
const PATCH_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
const PAGE = 100;

/** A resource id as one path segment. */
const enc = (id) => encodeURIComponent(String(id));
const lower = (value) => String(value ?? '').toLowerCase();
const present = (value) => value !== undefined && value !== null && value !== '';

function readDirectory(directory) {
  if (!directory || typeof directory !== 'object')
    throw new TypeError('directory must be an object');
  const users = directory.users ?? [];
  const groups = directory.groups ?? [];
  if (!Array.isArray(users) || !Array.isArray(groups))
    throw new TypeError('directory.users and directory.groups are lists');
  for (const user of users) {
    if (typeof user?.userName !== 'string' || user.userName === '')
      throw new TypeError('every user needs a userName');
  }
  for (const group of groups) {
    if (typeof group?.displayName !== 'string' || group.displayName === '')
      throw new TypeError('every group needs a displayName');
    if (!(group.members === undefined || Array.isArray(group.members)))
      throw new TypeError(`the members of ${group.displayName} are a list of userNames`);
  }
  return { users, groups };
}

/** The attributes of a file user, as the SCIM server should hold them. */
function wanted(user) {
  const email = user.email ?? (user.userName.includes('@') ? user.userName : undefined);
  const displayName =
    user.displayName ?? ([user.givenName, user.familyName].filter(present).join(' ') || undefined);
  return {
    active: user.active ?? true,
    givenName: user.givenName,
    familyName: user.familyName,
    displayName,
    email,
    externalId: user.externalId,
  };
}

function createBody(user) {
  const w = wanted(user);
  return {
    schemas: [USER_SCHEMA],
    userName: user.userName,
    ...(present(w.givenName) || present(w.familyName)
      ? {
          name: {
            ...(present(w.givenName) ? { givenName: w.givenName } : {}),
            ...(present(w.familyName) ? { familyName: w.familyName } : {}),
          },
        }
      : {}),
    ...(present(w.displayName) ? { displayName: w.displayName } : {}),
    ...(present(w.email) ? { emails: [{ value: w.email, primary: true, type: 'work' }] } : {}),
    ...(present(w.externalId) ? { externalId: w.externalId } : {}),
    active: w.active,
  };
}

/** What differs between the file user and the server's resource, as `{ attribute: value }`. */
function changesOf(user, resource) {
  const w = wanted(user);
  const changes = {};
  const primary =
    resource.emails?.find((e) => e.primary)?.value ?? resource.emails?.[0]?.value ?? undefined;
  if ((resource.active ?? true) !== w.active) changes.active = w.active;
  if (present(w.givenName) && resource.name?.givenName !== w.givenName)
    changes.givenName = w.givenName;
  if (present(w.familyName) && resource.name?.familyName !== w.familyName)
    changes.familyName = w.familyName;
  if (present(w.displayName) && resource.displayName !== w.displayName)
    changes.displayName = w.displayName;
  if (present(w.email) && lower(primary) !== lower(w.email)) changes.email = w.email;
  if (present(w.externalId) && resource.externalId !== w.externalId)
    changes.externalId = w.externalId;
  return changes;
}

function patchBody(operations) {
  return { schemas: [PATCH_SCHEMA], Operations: operations };
}

/** The PATCH body for a set of changed user attributes, in the style of Entra ID or Okta. */
function userPatch(style, changes) {
  if (style === 'okta') {
    const value = {};
    if ('active' in changes) value.active = changes.active;
    if ('displayName' in changes) value.displayName = changes.displayName;
    if ('externalId' in changes) value.externalId = changes.externalId;
    if ('givenName' in changes || 'familyName' in changes) {
      value.name = {
        ...('givenName' in changes ? { givenName: changes.givenName } : {}),
        ...('familyName' in changes ? { familyName: changes.familyName } : {}),
      };
    }
    if ('email' in changes) value.emails = [{ value: changes.email, primary: true, type: 'work' }];
    return patchBody([{ op: 'replace', value }]);
  }
  // Entra ID: one operation per attribute, a path, and booleans as the strings "True"/"False".
  const paths = {
    active: 'active',
    givenName: 'name.givenName',
    familyName: 'name.familyName',
    displayName: 'displayName',
    email: 'emails[type eq "work"].value',
    externalId: 'externalId',
  };
  return patchBody(
    Object.entries(changes).map(([key, value]) => ({
      op: 'Replace',
      path: paths[key],
      value: key === 'active' ? (value ? 'True' : 'False') : value,
    })),
  );
}

/** A SCIM filter string literal (RFC 7644 3.4.2.2: a JSON string). */
const filterString = (value) => JSON.stringify(String(value));

/**
 * The PATCH body that adds or removes group members. Both vendors add with `path: "members"` and
 * a list value. Entra ID removes the same way (`{"op":"Remove","path":"members","value":[{"value":
 * id}]}`); Okta removes one member per operation with a filter path and no value
 * (`{"op":"remove","path":"members[value eq \"id\"]"}`).
 */
function memberPatch(style, op, ids) {
  const list = ids.map((value) => ({ value }));
  if (op === 'add')
    return patchBody([{ op: style === 'okta' ? 'add' : 'Add', path: 'members', value: list }]);
  const operations =
    style === 'okta'
      ? ids.map((id) => ({ op: 'remove', path: `members[value eq ${filterString(id)}]` }))
      : [{ op: 'Remove', path: 'members', value: list }];
  return patchBody(operations);
}

/**
 * Makes the SCIM server at `baseUrl` match `directory`. Answers the requests made, in order:
 * `{ method, path, status, body? }`.
 */
export async function replayDirectory({
  baseUrl,
  token,
  directory,
  remove = 'deactivate',
  style = 'entra',
  fetch: fetchFn = globalThis.fetch,
}) {
  if (typeof baseUrl !== 'string' || baseUrl === '') throw new TypeError('baseUrl is required');
  if (typeof token !== 'string' || token === '') throw new TypeError('token is required');
  if (!REMOVE_MODES.includes(remove))
    throw new TypeError(`remove is one of ${REMOVE_MODES.join(', ')}`);
  if (!STYLES.includes(style)) throw new TypeError(`style is one of ${STYLES.join(', ')}`);
  const { users, groups } = readDirectory(directory);
  const root = baseUrl.replace(/\/+$/, '');
  const requests = [];

  async function call(method, path, body) {
    const res = await fetchFn(`${root}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/scim+json',
        ...(body !== undefined ? { 'content-type': 'application/scim+json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = res.status === 204 ? '' : await res.text();
    requests.push({ method, path, status: res.status, ...(body !== undefined ? { body } : {}) });
    let parsed;
    if (text !== '') {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
    }
    return { status: res.status, body: parsed };
  }

  async function listAll(kind) {
    const found = [];
    for (let start = 1; ; ) {
      const page = await call('GET', `/${kind}?startIndex=${start}&count=${PAGE}`);
      const resources = page.body?.Resources;
      if (page.status !== 200 || !Array.isArray(resources)) {
        if (page.status === 200) throw new Error(`GET /${kind} did not answer a list`);
        return found; // the request and its status are in the result
      }
      found.push(...resources);
      start += resources.length;
      if (resources.length === 0 || found.length >= (page.body.totalResults ?? 0)) return found;
    }
  }

  // ---------- users ----------
  const serverUsers = await listAll('Users');
  const matched = new Set();
  /** userName (lower case) -> server id, for the group members. */
  const idOf = new Map();
  for (const user of users) {
    const resource =
      serverUsers.find((r) => lower(r.userName) === lower(user.userName)) ??
      (present(user.externalId)
        ? serverUsers.find((r) => present(r.externalId) && r.externalId === user.externalId)
        : undefined);
    if (!resource) {
      const created = await call('POST', '/Users', createBody(user));
      if (created.status === 201 || created.status === 200) {
        if (typeof created.body?.id === 'string') idOf.set(lower(user.userName), created.body.id);
      }
      continue;
    }
    matched.add(resource);
    idOf.set(lower(user.userName), resource.id);
    const changes = changesOf(user, resource);
    if (Object.keys(changes).length > 0)
      await call('PATCH', `/Users/${enc(resource.id)}`, userPatch(style, changes));
  }

  // ---------- groups ----------
  const serverGroups = await listAll('Groups');
  const keptGroups = new Set();
  for (const group of groups) {
    const ids = [];
    for (const userName of group.members ?? []) {
      const id = idOf.get(lower(userName));
      if (id !== undefined && !ids.includes(id)) ids.push(id);
    }
    const resource = serverGroups.find((r) => r.displayName === group.displayName);
    if (!resource) {
      await call('POST', '/Groups', {
        schemas: [GROUP_SCHEMA],
        displayName: group.displayName,
        ...(present(group.externalId) ? { externalId: group.externalId } : {}),
        members: ids.map((value) => ({ value })),
      });
      continue;
    }
    keptGroups.add(resource);
    const current = (resource.members ?? []).map((m) => m.value);
    const toAdd = ids.filter((id) => !current.includes(id));
    const toRemove = current.filter((id) => !ids.includes(id));
    if (toAdd.length > 0)
      await call('PATCH', `/Groups/${enc(resource.id)}`, memberPatch(style, 'add', toAdd));
    if (toRemove.length > 0)
      await call('PATCH', `/Groups/${enc(resource.id)}`, memberPatch(style, 'remove', toRemove));
  }
  for (const resource of serverGroups) {
    if (!keptGroups.has(resource)) await call('DELETE', `/Groups/${enc(resource.id)}`);
  }

  // ---------- users the file no longer lists ----------
  for (const resource of serverUsers) {
    if (matched.has(resource)) continue;
    if (remove === 'delete') {
      await call('DELETE', `/Users/${enc(resource.id)}`);
    } else if ((resource.active ?? true) !== false) {
      await call('PATCH', `/Users/${enc(resource.id)}`, userPatch(style, { active: false }));
    }
  }
  return requests;
}

const USAGE = `Usage: node tools/idp-mock/directory.mjs --base <https://host/api/scim/v2> --token <token> --file <directory.json>
                                       [--remove deactivate|delete] [--style entra|okta]

Makes the SCIM 2.0 server at --base match the directory file (see tools/idp-mock/fixtures/directory.sample.json):
users created and changed, users missing from the file deactivated (default) or deleted, groups created with
their members, members added and removed, groups missing from the file deleted.

  --base     the SCIM base address, e.g. https://acme.example.com/api/scim/v2
  --token    the bearer token of the SCIM server (also read from SCIM_TOKEN)
  --file     the directory file (JSON: { "users": [...], "groups": [...] })
  --remove   deactivate (default) or delete the users the file no longer lists
  --style    entra (default: one patch operation per attribute, "op":"Replace", "path") or
             okta ("op":"replace" with the attributes as the value)
  --help     print this text

Prints one line per request: method, path, status. Exits 1 when a request was refused (status 400 or more).`;

function argOf(argv, name) {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

export async function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return 0;
  }
  const baseUrl = argOf(argv, '--base');
  const token = argOf(argv, '--token') ?? process.env.SCIM_TOKEN;
  const file = argOf(argv, '--file');
  if (!baseUrl || !token || !file) {
    console.error(`${USAGE}\n\n--base, --token and --file are required.`);
    return 2;
  }
  let directory;
  try {
    directory = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    console.error(`cannot read ${file}: ${error.message}`);
    return 2;
  }
  const requests = await replayDirectory({
    baseUrl,
    token,
    directory,
    remove: argOf(argv, '--remove') ?? 'deactivate',
    style: argOf(argv, '--style') ?? 'entra',
  });
  for (const r of requests) console.log(`${r.method} ${r.path} ${r.status}`);
  return requests.some((r) => r.status >= 400) ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(error.message);
      process.exit(2);
    },
  );
}
