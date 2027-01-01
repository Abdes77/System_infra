// What the server's refusal of a publish or a rollback says about roles, in words: each issue at a
// role (`objects.<role id>`) becomes a sentence under that role's name. A role is known by its id,
// never by the code, because fields and formulas are refused with some of the same codes; those
// issues keep the words of `publishIssueText`. Pure.
import type { BuilderApi, DraftIssue } from '../source.ts';
import { describeError, publishIssueText, ROLE_ISSUES } from '../store.ts';

type Translate = (key: string, values?: Record<string, string>) => string;
/** The name of an object, undefined for an id that is none. */
type NameOf = (id: string) => string | undefined;

export interface RefusedRole {
  roleId: string;
  name: string;
  /** Why; several reasons follow each other. */
  sentence: string;
}

const TAGS_KEY = 'access.tags';
/** The message of `exceeds_own_rights` at a role that comes back while somebody still has its id. */
const STILL_HELD = 'role_still_held';
/** The message of it at a role that opens a field beside another role of its holders. */
const OPENED = 'field_opened';

/** The id of the object an issue is about; undefined for an issue about none. */
export const issueObject = (issue: DraftIssue): string | undefined =>
  /^objects\.([^.]+)/.exec(issue.path)?.[1];

/**
 * Who may hold a role, and that somebody still has it, is said in the same words as in the list of
 * problems (`IssueText`).
 */
function sentenceKey({ code, message }: DraftIssue): string {
  if (ROLE_ISSUES.includes(code)) return `publishIssue.${code}`;
  switch (code) {
    case 'exceeds_own_rights':
      return message === STILL_HELD ? `publishIssue.${STILL_HELD}` : `roles.refused.${code}`;
    case 'last_admin':
      return `roles.refused.${code}`;
    case 'feature_off':
      return `roles.refused.${message === TAGS_KEY ? 'feature_off_tags' : code}`;
    default:
      return 'roles.refused.unknown';
  }
}

/**
 * The roles the issues are about, each once, and the issues about anything else. `t` translates in
 * the namespace `builder`; `roleName` names a role of the draft or of the published version, and
 * `fieldName` a field.
 */
export function refusedRoles(
  issues: readonly DraftIssue[],
  t: Translate,
  roleName: NameOf,
  fieldName: NameOf = () => undefined,
): { roles: RefusedRole[]; rest: DraftIssue[] } {
  const found = new Map<string, { name: string; sentences: Set<string> }>();
  const rest: DraftIssue[] = [];
  for (const issue of issues) {
    const roleId = issueObject(issue);
    const name = roleId === undefined ? undefined : roleName(roleId);
    if (roleId === undefined || name === undefined) {
      rest.push(issue);
      continue;
    }
    const role = found.get(roleId) ?? { name, sentences: new Set<string>() };
    const field = issue.fieldId === undefined ? undefined : fieldName(issue.fieldId);
    role.sentences.add(
      issue.message === OPENED
        ? field === undefined
          ? t('roles.refused.hidden_opened')
          : t(`roles.refused.${OPENED}`, { field })
        : t(sentenceKey(issue), { role: name }),
    );
    found.set(roleId, role);
  }
  const roles = [...found].map(([roleId, { name, sentences }]) => ({
    roleId,
    name,
    sentence: [...sentences].join(' '),
  }));
  return { roles, rest };
}

/** How long the names of the published version are waited for: the refusal is said without them. */
export const PUBLISHED_WAIT_MS = 10_000;

type PublishedRoles = Awaited<
  ReturnType<NonNullable<BuilderApi['config']>['resolved']>
>['config']['roles'];

/**
 * The roles of the published version, for their names: a role that was removed in the draft has its
 * name only there. None when there is no answer, or none in time.
 */
export async function publishedRoles(api: BuilderApi): Promise<PublishedRoles> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, PUBLISHED_WAIT_MS, undefined);
  });
  try {
    return (await Promise.race([api.config?.resolved(), late]))?.config.roles ?? [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The sentences for a missing key at an object that is no role, by the key: with its name, and
 * without where nobody can name it. Both keys govern a part of roles and of fields, so without the
 * object nothing tells which of the two it is.
 */
const MISSING_KEY: Readonly<Record<string, string>> = {
  'access.rules': 'rules',
  [TAGS_KEY]: 'tags',
};

/**
 * The issues beside those of roles as one line, null without any: what `describeError` says of
 * them. A missing key is said in a sentence with the object's name. An object nobody here can name
 * (a rollback brings back one that is gone from the draft and from the published version) is said
 * without its id where there is a sentence for the issue.
 */
export function otherRefusals(
  message: string,
  rest: readonly DraftIssue[],
  t: Translate,
  objectName: NameOf,
): string | null {
  const textOf = (issue: Parameters<typeof publishIssueText>[1]) =>
    publishIssueText(t, issue, objectName);
  const bare = new Set<string>();
  const named = rest.filter((issue) => {
    const id = issueObject(issue);
    if (id === undefined) return true;
    const name = objectName(id);
    const missing = issue.code === 'feature_off' ? MISSING_KEY[String(issue.message)] : undefined;
    const text = missing
      ? name === undefined
        ? t(`roles.refused.nameless_${missing}`)
        : t(`roles.refused.named_${missing}`, { name })
      : name === undefined
        ? textOf(issue)
        : undefined;
    // `publishIssueText` puts the id where a field has no name.
    if (text === undefined || text.includes(id)) return true;
    bare.add(text);
    return false;
  });
  const said =
    named.length > 0 ? [describeError({ message, data: { issues: named } }, textOf)] : [];
  return [...said, ...bare].join(' ') || null;
}
