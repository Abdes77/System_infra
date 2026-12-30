// The tag rules of a role (design part 12, 2.12; TUI02S08a), for every record type or inside one:
// a row per tag that is built in, used on a field or named by a rule. A choice that opens fields to
// the role names them first. Without `access.tags` the rules are only read. And the words for what
// a field is in the end (`effective.ts`).
import { type RoleBody, TAG_RULES_MAX } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { BUILT_IN_TAGS, type SchemaView } from '@erp/records/model';
import { Button } from '@erp/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { selectClass } from '../forms/parts.tsx';
import { type FieldState, type Opened, openedBy, tagRulesOf, withTagRule } from './effective.ts';
import type { FieldAccess } from './model.ts';

/** `values` and everything it held before: a row stays while the role is open, so it can be set back. */
export function useSeen(values: readonly string[]): string[] {
  const seen = useRef(new Set<string>());
  for (const value of values) seen.current.add(value);
  return [...seen.current];
}

/** The name of a tag: a built-in one from the catalog, any other as it is written. */
export function useTagName(): (tag: string) => string {
  const { t } = useTranslation('builder');
  return (tag) =>
    (BUILT_IN_TAGS as readonly string[]).includes(tag) ? t(`data.tags.builtIn.${tag}.name`) : tag;
}

/** The names of the draft's fields and record types. */
export interface RoleNames {
  field(id: string): string;
  type(id: string): string;
}

export interface TagRulesProps {
  /** Absent: the rules of the whole role. */
  type?: { id: string; name: string };
  roleId: string;
  body: RoleBody;
  /** The workspace's own tags; the built-in ones always stand first. */
  tags: readonly string[];
  schema: SchemaView | undefined;
  names: RoleNames;
  /** Whether the workspace has `access.tags`. */
  editable: boolean;
  onBody(body: RoleBody): void;
}

/** `opened` is undefined where the draft's schema cannot be read: nobody can say which fields. */
type Question = { body: RoleBody; tag: string; next: RoleBody; opened: Opened | undefined };

/** How much a rule takes away. */
const STRICT: Readonly<Record<FieldAccess, number>> = { readonly: 1, hidden: 2 };
const strictness = (access: FieldAccess | undefined) => (access === undefined ? 0 : STRICT[access]);

export function TagRules(props: TagRulesProps) {
  const { type, roleId, body, tags, schema, names, editable, onBody } = props;
  const { t } = useTranslation('builder');
  const nameOf = useTagName();
  const base = useId();
  const box = useRef<HTMLFieldSetElement>(null);
  /** A choice that opens fields waits here; one made on another body of the role is gone. */
  const [asked, setAsked] = useState<Question | null>(null);
  const question = asked?.body === body ? asked : null;
  const [full, setFull] = useState<string | null>(null);
  const rules = tagRulesOf(body, type?.id);
  const count = Object.keys(rules).length;
  // Its own only: a tag may be called `constructor`.
  const ruleOf = (tag: string) => (Object.hasOwn(rules, tag) ? rules[tag] : undefined);

  // The buttons of the question go with it: the focus goes back to the rule it was about.
  const focusTag = useRef<string | null>(null);
  useEffect(() => {
    if (focusTag.current === null) return;
    const row = [...(box.current?.querySelectorAll<HTMLElement>('[data-tag]') ?? [])].find(
      (x) => x.dataset.tag === focusTag.current,
    );
    focusTag.current = null;
    row?.querySelector('select')?.focus();
  });

  const accessName = (access: FieldAccess) => t(`roles.access.${access}`);

  if (!editable) {
    const named = Object.entries(rules);
    if (type && named.length === 0) return null;
    return (
      <div data-slot="role-tags" className="flex flex-col gap-1 text-sm">
        <p className="m-0 font-medium">
          {type ? t('roles.tags.inType', { type: type.name }) : t('roles.tags.title')}
        </p>
        {named.length > 0 ? (
          <ul className="m-0 list-disc ps-6">
            {named.map(([tag, access]) => (
              <li key={tag} data-tag={tag}>
                {t('roles.tags.words', { tag: nameOf(tag), access: accessName(access) })}
              </li>
            ))}
          </ul>
        ) : null}
        {type ? null : (
          <p data-slot="role-tags-off" className="m-0 text-muted-foreground">
            {t(named.length > 0 ? 'roles.tags.locked' : 'roles.tags.notIncluded')}
          </p>
        )}
      </div>
    );
  }

  const choose = (tag: string, access: FieldAccess | undefined) => {
    setAsked(null);
    setFull(null);
    if (access === ruleOf(tag)) return;
    if (access !== undefined && ruleOf(tag) === undefined && count >= TAG_RULES_MAX) {
      setFull(tag);
      return;
    }
    const next = withTagRule(body, type?.id, tag, access);
    const opened = schema && openedBy(schema, roleId, body, next);
    const opens = opened
      ? opened.seen.length + opened.writable.length > 0
      : strictness(access) < strictness(ruleOf(tag));
    if (opens) {
      setAsked({ body, tag, next, opened });
      return;
    }
    onBody(next);
  };
  const answer = (apply: boolean) => {
    if (!question) return;
    focusTag.current = question.tag;
    setAsked(null);
    if (apply) onBody(question.next);
  };
  const listed = (fields: Opened['seen']) =>
    fields
      .map((f) =>
        type?.id === f.typeId
          ? names.field(f.fieldId)
          : t('roles.tags.fieldOf', { field: names.field(f.fieldId), type: names.type(f.typeId) }),
      )
      .join(', ');

  const inUse = schema?.types.some((x) => x.fields.some((f) => (f.tags ?? []).length > 0));
  return (
    <fieldset
      ref={box}
      data-slot="role-tags"
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      <legend className="mb-1 p-0 text-sm font-medium">
        {type ? t('roles.tags.inType', { type: type.name }) : t('roles.tags.title')}
      </legend>
      {type ? null : (
        <>
          <p className="m-0 text-sm text-muted-foreground">{t('roles.tags.hint')}</p>
          {inUse ? null : (
            <p data-slot="role-tags-unused" className="m-0 text-sm text-muted-foreground">
              {t('roles.tags.unused')}
            </p>
          )}
        </>
      )}
      {[...BUILT_IN_TAGS, ...tags].map((tag, i) => {
        const problem = `${base}-${i}`;
        return (
          <div key={tag} data-tag={tag} className="flex flex-col gap-1">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
              <span className="min-w-0 flex-1 break-words text-sm">{nameOf(tag)}</span>
              <select
                className={`${selectClass} sm:w-auto`}
                aria-label={
                  type
                    ? t('roles.tags.ruleIn', { tag: nameOf(tag), type: type.name })
                    : t('roles.tags.rule', { tag: nameOf(tag) })
                }
                aria-describedby={full === tag || question?.tag === tag ? problem : undefined}
                aria-invalid={full === tag || undefined}
                value={ruleOf(tag) ?? ''}
                onChange={(e) =>
                  choose(tag, e.target.value === '' ? undefined : (e.target.value as FieldAccess))
                }
              >
                <option value="">{t('roles.tags.none')}</option>
                <option value="readonly">{accessName('readonly')}</option>
                <option value="hidden">{accessName('hidden')}</option>
              </select>
            </div>
            {full === tag ? (
              <p id={problem} role="alert" className="m-0 text-sm text-destructive">
                {t('roles.tags.full', { max: TAG_RULES_MAX })}
              </p>
            ) : null}
            {question?.tag === tag ? (
              <div data-slot="role-tag-opens" className="flex flex-col gap-2 rounded-md border p-3">
                <div id={problem} role="alert" className="flex flex-col gap-1 text-sm">
                  {question.opened ? null : <p className="m-0">{t('roles.tags.opensUnknown')}</p>}
                  {question.opened && question.opened.seen.length > 0 ? (
                    <p className="m-0">
                      {t('roles.tags.seen', { fields: listed(question.opened.seen) })}
                    </p>
                  ) : null}
                  {question.opened && question.opened.writable.length > 0 ? (
                    <p className="m-0">
                      {t('roles.tags.writable', { fields: listed(question.opened.writable) })}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={() => answer(false)}>
                    {t('roles.reach.keep')}
                  </Button>
                  <Button type="button" onClick={() => answer(true)}>
                    {t('roles.tags.apply')}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}

/** What a field is for the role in the end, and why, in words. */
export function useStateWords(names: RoleNames): (state: FieldState) => string {
  const { t } = useTranslation('builder');
  const nameOf = useTagName();
  return (state) => {
    if (state.access === 'visible') return t('roles.why.visible');
    const { access, why } = state;
    if (why.by === 'computed') return t('roles.why.computed');
    if (why.by === 'portal') return t('roles.why.portal');
    if (why.by === 'source') {
      const from = [
        ...why.fields.map(names.field),
        ...why.types.map((id) => t('roles.why.recordsOf', { type: names.type(id) })),
      ];
      return from.length > 0
        ? t(`roles.why.source.${why.how}`, { names: from.join(', ') })
        : t('roles.why.source.unclear');
    }
    if (why.tags.length === 0) return t(`roles.why.${access}.own`);
    return t(`roles.why.${access}.${why.own ? 'both' : 'tags'}`, {
      count: why.tags.length,
      tags: why.tags.map(nameOf).join(', '),
    });
  };
}
