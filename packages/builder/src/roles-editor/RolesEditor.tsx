// The roles editor (S062): the roles of the workspace, a new role, and for one role its name,
// its grants, a rule per record type (read, create, update, delete, each for every record, for
// own records only or under a condition) and a choice per field (visible, read-only, hidden).
// Every change is one `draftApply` of the whole role; the screen shows it at once. A rule nobody
// changed goes back as it was, and a condition that is not finished is never sent: it holds
// publishing back until it is finished or left (`reach.ts`, `ActionRule`).
import { type LiveObject, parseRoleCondition, type RoleBody } from '@erp/config';
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { SYSTEM_FIELDS } from '@erp/records/model';
import { Button, Label } from '@erp/ui';
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ConditionEditor } from '../condition/ConditionEditor.tsx';
import { roleVariables, same } from '../condition/model.ts';
import type { ConditionChange, ConditionField, ConditionNames } from '../condition/types.ts';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { LocalizedTextEditor } from '../forms/index.ts';
import { selectClass } from '../forms/parts.tsx';
import { textValid } from '../schema-editor/model.ts';
import { CopyRole } from './CopyRole.tsx';
import { batchOps } from './copy.ts';
import {
  type ActionMode,
  addRoleOps,
  type FieldAccess,
  fieldAccess,
  GRANT_KEYS,
  type GrantKey,
  grantCatalogKey,
  moveRoleOps,
  ROLE_APPS_FEATURE,
  type RoleObject,
  RULE_ACTIONS,
  type RuleAction,
  rolesOf,
  setFieldAccess,
  setGrant,
  updateRoleOps,
  withHomePage,
} from './model.ts';
import { type Reach, type RuleChange, reachOf, ruleAt, ruleOf, withRule } from './reach.ts';

interface TypeView {
  id: string;
  key: string;
  name: Record<string, string>;
  /** The fields of the type; what a condition of today may name. */
  fields: (ConditionField & { key: string; name: Record<string, string> })[];
}

function typeViews(objects: readonly LiveObject[]): TypeView[] {
  const fields = objects.flatMap((o) => (o.kind === 'field' ? [o] : []));
  return objects
    .flatMap((o) => (o.kind === 'record_type' ? [o] : []))
    .map((o) => ({
      id: o.id,
      key: o.key,
      name: o.body.pluralName,
      fields: fields
        .filter((f) => f.body.typeId === o.id)
        .sort((a, b) => a.body.order - b.body.order || (a.id < b.id ? -1 : 1))
        .map((f) => ({
          id: f.id,
          key: f.key,
          type: f.body.type,
          name: f.body.name,
          options: f.body.options,
          targetTypeId: f.body.targetTypeId,
        })),
    }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** The value as long as it stays deep equal: a saved draft builds every object anew. */
function useKept<T>(value: T): T {
  const kept = useRef(value);
  if (!same(kept.current, value)) kept.current = value;
  return kept.current;
}

export function RolesEditor() {
  const { t, i18n } = useTranslation('builder');
  const { store } = useBuilder();
  const prefix = useKeyPrefix();
  const roles = useMemo(() => rolesOf(store.objects), [store.objects]);
  const types = useKept(useMemo(() => typeViews(store.objects), [store.objects]));
  const [roleId, setRoleId] = useState<string | null>(null);
  const role = roles.find((r) => r.id === roleId);
  const nameOf = (r: RoleObject) => text(r.body.name, i18n.language) || r.key;

  return (
    <div data-slot="roles-editor" className="grid gap-4 lg:grid-cols-[14rem_1fr]">
      <nav aria-label={t('roles.list')} data-slot="role-list" className="flex flex-col gap-1">
        <h2 className="m-0 text-lg font-semibold">{t('roles.title')}</h2>
        {roles.map((r) => (
          <Button
            key={r.id}
            type="button"
            size="sm"
            variant={r.id === roleId ? 'secondary' : 'ghost'}
            className="justify-start"
            data-role-key={r.key}
            aria-current={r.id === roleId ? 'true' : undefined}
            onClick={() => setRoleId(r.id)}
          >
            {nameOf(r)}
          </Button>
        ))}
        <NewRole
          onCreate={async (name) => {
            const id = newId();
            const ok = await store.applyOps(
              addRoleOps({ id, name }, new Set(roles.map((r) => r.key)), prefix),
            );
            if (ok) setRoleId(id);
            return ok;
          }}
        />
      </nav>
      {role ? (
        // A discard starts the role anew: what was half typed goes, the stored rules stand there.
        <RoleDetail
          key={`${role.id}:${store.discards}`}
          role={role}
          roles={roles}
          types={types}
          onCopied={setRoleId}
        />
      ) : (
        <p className="text-sm text-muted-foreground">{t('roles.choose')}</p>
      )}
    </div>
  );
}

function NewRole({ onCreate }: { onCreate(name: Record<string, string>): Promise<boolean> }) {
  const { t } = useTranslation('builder');
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<Record<string, string>>({ en: '' });
  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        {t('roles.new')}
      </Button>
    );
  }
  return (
    <section data-slot="role-form" className="flex flex-col gap-2 rounded-md border p-2">
      <LocalizedTextEditor label={t('roles.name')} value={name} onChange={setName} />
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!textValid(name)}
          onClick={async () => {
            if (await onCreate(name)) {
              setName({ en: '' });
              setOpen(false);
            }
          }}
        >
          {t('roles.create')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
          {t('roles.cancel')}
        </Button>
      </div>
    </section>
  );
}

/**
 * The body of a role as it is on screen. A change shows at once and goes to the draft in order;
 * what the draft refuses is shown as the draft has it.
 */
function useRoleBody(role: RoleObject) {
  const { store } = useBuilder();
  const [body, setBody] = useState<RoleBody>(role.body);
  const [refused, setRefused] = useState(0);
  const sent = useRef(JSON.stringify(role.body));
  const inflight = useRef(0);
  const latest = useRef(role);
  latest.current = role;
  // A body that arrives from the draft and is not what was sent last replaces the screen's,
  // unless a send is still on its way.
  useEffect(() => {
    if (inflight.current > 0) return;
    const key = JSON.stringify(role.body);
    if (key !== sent.current) {
      sent.current = key;
      setBody(role.body);
    }
  }, [role.body]);
  // A send the draft refused: show the draft as it is.
  useEffect(() => {
    if (refused === 0) return;
    sent.current = JSON.stringify(latest.current.body);
    setBody(latest.current.body);
  }, [refused]);
  const change = useCallback(
    (next: RoleBody, send = true) => {
      setBody(next);
      if (!send) return;
      sent.current = JSON.stringify(next);
      inflight.current += 1;
      void store.applyOps(updateRoleOps(role, next)).then((ok) => {
        inflight.current -= 1;
        if (!ok && inflight.current === 0) setRefused((n) => n + 1);
      });
    },
    [store, role],
  );
  return [body, change] as const;
}

function RoleDetail({
  role,
  roles,
  types,
  onCopied,
}: {
  role: RoleObject;
  roles: readonly RoleObject[];
  types: readonly TypeView[];
  onCopied(id: string): void;
}) {
  const { t } = useTranslation('builder');
  const [body, change] = useRoleBody(role);
  return (
    <div data-slot="role-work" data-role-key={role.key} className="flex flex-col gap-4">
      <section className="flex flex-col gap-3 rounded-md border p-3">
        <LocalizedTextEditor
          label={t('roles.name')}
          value={body.name}
          onChange={(name) => change({ ...body, name }, textValid(name))}
        />
        <fieldset data-slot="role-grants" className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
          <legend className="mb-1 text-sm font-medium">{t('roles.grants')}</legend>
          {GRANT_KEYS.map((key: GrantKey) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={body.grants[key] === true}
                onChange={(e) => change(setGrant(body, key, e.target.checked))}
              />
              <span>
                {t(`roles.grant.${grantCatalogKey(key)}`)}
                <span className="ms-2 text-xs text-muted-foreground">
                  {t(`roles.grantHint.${grantCatalogKey(key)}`)}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      </section>
      <RoleApp role={role} roles={roles} body={body} change={change} onCopied={onCopied} />
      <h3 className="m-0 text-base font-medium">{t('roles.rules')}</h3>
      <p className="m-0 text-sm text-muted-foreground">{t('roles.rulesHint')}</p>
      {types.map((type) => (
        <TypeRules
          key={type.id}
          roleId={role.id}
          type={type}
          rules={body.rules}
          onRules={(rules) => change({ ...body, rules })}
        />
      ))}
    </div>
  );
}

/**
 * The role's app: its place in the list and its home page (they need the feature
 * `builder.role_apps`; without it they are shown and cannot be changed) and the copy of the app
 * to a new role.
 */
function RoleApp({
  role,
  roles,
  body,
  change,
  onCopied,
}: {
  role: RoleObject;
  roles: readonly RoleObject[];
  body: RoleBody;
  change(next: RoleBody): void;
  onCopied(id: string): void;
}) {
  const { t, i18n } = useTranslation('builder');
  const { store, features } = useBuilder();
  const base = useId();
  const apps = features.includes(ROLE_APPS_FEATURE);
  const position = roles.findIndex((r) => r.id === role.id);
  const pages = useMemo(
    () =>
      store.pages
        .map((p) => ({ id: p.id, title: text(p.body.title, i18n.language) || p.key }))
        .sort((a, b) => a.title.localeCompare(b.title)),
    [store.pages, i18n.language],
  );
  const home = body.homePageId;
  const homeTitle = home === undefined ? undefined : pages.find((p) => p.id === home)?.title;
  // A renumbering writes every role whose place changes, which can be more than one call takes
  // (`DRAFT_OPS_MAX`): it goes in batches, and a refused batch stops the rest.
  const move = async (delta: -1 | 1) => {
    for (const batch of batchOps(moveRoleOps(roles, role.id, delta))) {
      if (!(await store.applyOps(batch))) return;
    }
  };
  return (
    <section
      data-slot="role-app"
      aria-labelledby={`${base}-title`}
      className="flex flex-col gap-3 rounded-md border p-3"
    >
      <h3 id={`${base}-title`} className="m-0 text-base font-medium">
        {t('roles.app.title')}
      </h3>
      <div data-slot="role-order" className="flex flex-wrap items-center gap-2 text-sm">
        <span>{t('roles.app.position', { position: position + 1, total: roles.length })}</span>
        {apps ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={position <= 0}
              onClick={() => void move(-1)}
            >
              {t('roles.app.earlierShort')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={position < 0 || position >= roles.length - 1}
              onClick={() => void move(1)}
            >
              {t('roles.app.laterShort')}
            </Button>
          </>
        ) : null}
      </div>
      {apps ? (
        <div data-slot="role-home" className="flex flex-col gap-1.5">
          <Label htmlFor={`${base}-home`}>{t('roles.app.home')}</Label>
          <select
            id={`${base}-home`}
            className={selectClass}
            value={home ?? ''}
            onChange={(e) => change(withHomePage(body, e.target.value || undefined))}
          >
            <option value="">{t('roles.app.homeNone')}</option>
            {home !== undefined && homeTitle === undefined ? (
              <option value={home}>{t('roles.app.homeMissing')}</option>
            ) : null}
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <>
          <p data-slot="role-home" className="m-0 text-sm">
            {t('roles.app.home')}:{' '}
            {home === undefined
              ? t('roles.app.homeNone')
              : (homeTitle ?? t('roles.app.homeMissing'))}
          </p>
          <p data-slot="role-apps-off" className="m-0 text-xs text-muted-foreground">
            {t('roles.app.notIncluded')}
          </p>
        </>
      )}
      <div>
        <CopyRole role={role} onCopied={onCopied} />
      </div>
    </section>
  );
}

/** The names a condition's words use; no variable is offered yet, a stored one is said in words. */
function useConditionNames(type: TypeView) {
  const { t, i18n } = useTranslation('builder');
  const lang = i18n.language;
  return useMemo(() => {
    const variables = roleVariables((key) => t(key)).map((v) => ({ ...v, fits: () => false }));
    const names: ConditionNames = {
      fields: Object.fromEntries([
        ...Object.entries(SYSTEM_FIELDS).map(([id, field]) => [
          id,
          {
            name: t(`records:list.system.${id}`),
            type: field.type,
            ...(id === 'id' ? { targetTypeId: type.id } : {}),
          },
        ]),
        ...type.fields.map((f) => [
          f.id,
          {
            name: text(f.name, lang) || t('condition.gone.field'),
            type: f.type,
            ...(f.targetTypeId === undefined ? {} : { targetTypeId: f.targetTypeId }),
            options: Object.fromEntries(
              (f.options ?? []).map((o) => [o.id, text(o.label ?? {}, lang) || o.id]),
            ),
          },
        ]),
      ]),
      variables: Object.fromEntries(variables.map((v) => [v.name, v.label])),
    };
    return { variables, names };
  }, [type, t, lang]);
}
type TypeWords = ReturnType<typeof useConditionNames>;

function TypeRules({
  roleId,
  type,
  rules,
  onRules,
}: {
  roleId: string;
  type: TypeView;
  rules: RoleBody['rules'];
  onRules(rules: RoleBody['rules']): void;
}) {
  const { t, i18n } = useTranslation('builder');
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const name = text(type.name, i18n.language) || type.key;
  const hiddenCount = Object.keys(rules[type.id]?.fields ?? {}).length;
  const words = useConditionNames(type);
  return (
    <section
      data-slot="role-type"
      data-type-key={type.key}
      className="flex flex-col gap-3 rounded-md border p-3"
    >
      <h4 className="m-0 text-sm font-semibold">{name}</h4>
      <div className="grid gap-3 md:grid-cols-2">
        {RULE_ACTIONS.map((action) => (
          <ActionRule
            key={action}
            action={action}
            typeName={name}
            roleId={roleId}
            type={type}
            words={words}
            rule={ruleAt(rules, type.id, action)}
            onRule={(change) => onRules(withRule(rules, type.id, action, change))}
          />
        ))}
      </div>
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={fieldsOpen}
          onClick={() => setFieldsOpen(!fieldsOpen)}
        >
          {t('roles.fields', { limited: hiddenCount })}
        </Button>
      </div>
      {fieldsOpen ? (
        <ul data-slot="role-fields" className="m-0 flex list-none flex-col gap-1 p-0">
          {type.fields.length === 0 ? (
            <li className="text-sm text-muted-foreground">{t('roles.noFields')}</li>
          ) : null}
          {type.fields.map((f) => {
            const fieldName = text(f.name, i18n.language) || f.key;
            return (
              <li
                key={f.id}
                data-field-key={f.key}
                className="flex items-center justify-between gap-2"
              >
                <span className="text-sm">{fieldName}</span>
                <select
                  className={`${selectClass} w-auto`}
                  aria-label={t('roles.fieldAccess', { field: fieldName, type: name })}
                  value={fieldAccess(rules, type.id, f.id)}
                  onChange={(e) =>
                    onRules(
                      setFieldAccess(
                        rules,
                        type.id,
                        f.id,
                        e.target.value as FieldAccess | 'visible',
                      ),
                    )
                  }
                >
                  <option value="visible">{t('roles.access.visible')}</option>
                  <option value="readonly">{t('roles.access.readonly')}</option>
                  <option value="hidden">{t('roles.access.hidden')}</option>
                </select>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

/** The choice that shows a reach: units, colleagues, links and kept rules are conditions today. */
function modeOf(reach: Reach): ActionMode {
  return reach.kind === 'none' || reach.kind === 'all' || reach.kind === 'own'
    ? reach.kind
    : 'condition';
}

const checkRoleCondition = (raw: unknown): void => {
  // For its refusal only: its answer holds stand-in ids.
  parseRoleCondition(raw);
};

/**
 * A condition may have a hundred lines, and every change of the role renders the role several
 * times: the editor is drawn again only when something of its own changed.
 */
const ConditionOfRule = memo(ConditionEditor);

/**
 * The rule of one action. While a condition is being made, `editing` keeps its lines on screen
 * whatever the rule is; `chosen` says that it began empty, and `open` that it is not finished: then
 * nothing of the action is sent, what is stored stays, and publishing waits.
 */
function ActionRule({
  action,
  typeName,
  roleId,
  type,
  words,
  rule: given,
  onRule,
}: {
  action: RuleAction;
  typeName: string;
  roleId: string;
  type: TypeView;
  words: TypeWords;
  rule: unknown;
  onRule(change: RuleChange): void;
}) {
  const { t } = useTranslation('builder');
  const { invalid, setInvalid } = useBuilder().store;
  const { fields } = type;
  // The draft may give the same rule with its members in another order: that is no other rule, and
  // the condition editor, which goes by the text of its value, must not start over for it.
  const rule = useKept(given);
  const stored = (rule ?? {}) as { when?: Expr; via?: unknown };
  const reach = useMemo(() => reachOf(rule, fields, 'none'), [rule, fields]);
  const mode = modeOf(reach);
  const [edit, setEdit] = useState({ editing: false, chosen: false, open: false });
  /** Counts the times the condition editor starts anew from what is stored. */
  const [round, setRound] = useState(0);
  const shown: ActionMode = edit.editing ? 'condition' : mode;
  const actionName = t(`roles.action.${action}`);

  // Another rule than the one this control made (a refusal, a newer draft), or other fields: the
  // condition editor shows what is stored again, so nothing is half made any more. It is made anew,
  // since its own value may be the one it had: only the links beside it changed.
  const shape = JSON.stringify(fields.map((f) => [f.id, f.type, f.options?.map((o) => o.id)]));
  const known = useRef({ rule, shape });
  useEffect(() => {
    const before = known.current;
    known.current = { rule, shape };
    if (before.shape === shape && same(before.rule, rule)) return;
    setEdit({ editing: false, chosen: false, open: false });
    setRound((n) => n + 1);
  }, [rule, shape]);

  // The hold on publishing. The store forgets it with a refused page save while the lines are still
  // on screen: it is set again. Leaving the role takes it away with the lines.
  const cause = `role:${roleId}:${type.id}:${action}`;
  const held = invalid.has(cause);
  useEffect(() => {
    if (held !== edit.open) setInvalid(cause, edit.open);
  }, [held, edit.open, cause, setInvalid]);
  useEffect(() => () => setInvalid(cause, false), [cause, setInvalid]);

  const send = (next: unknown) => {
    if (same(next, rule)) return;
    known.current = { rule: next, shape };
    onRule(next === undefined ? { remove: true } : { set: next });
  };
  const choose = (next: ActionMode) => {
    if (next === 'condition') {
      setEdit({ editing: true, chosen: true, open: true });
      return;
    }
    setEdit({ editing: false, chosen: false, open: false });
    if (next === mode) return;
    const change = ruleOf({ kind: next }, 'none');
    if ('remove' in change) send(undefined);
    // Links narrow "own records" too, so they stay with it, as they always did.
    else if (next === 'own' && stored.via !== undefined) {
      send({ ...(change.set as object), via: stored.via });
    } else send(change.set);
  };
  const onCondition = (change: ConditionChange) => {
    if (change.status !== 'complete') {
      setEdit((e) => ({ ...e, editing: true, open: true }));
      return;
    }
    setEdit({ editing: true, chosen: false, open: false });
    // The links of the rule stay: with the condition both must hold.
    const links = stored.via === undefined ? {} : { via: stored.via };
    send({ allow: true, when: change.value, ...links });
  };
  const latest = useRef(onCondition);
  latest.current = onCondition;
  const onChange = useCallback((change: ConditionChange) => latest.current(change), []);

  return (
    <div data-slot="role-action" data-action={action} className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{actionName}</span>
      <select
        className={selectClass}
        aria-label={t('roles.actionLabel', { action: actionName, type: typeName })}
        value={shown}
        onChange={(e) => choose(e.target.value as ActionMode)}
      >
        <option value="none">{t('roles.mode.none')}</option>
        <option value="all">{t('roles.mode.all')}</option>
        <option value="own">{t('roles.mode.own')}</option>
        <option value="condition">{t('roles.mode.condition')}</option>
      </select>
      {shown === 'condition' ? (
        <>
          <ConditionOfRule
            key={round}
            label={t('roles.condition', { action: actionName, type: typeName })}
            value={edit.chosen ? undefined : stored.when}
            onChange={onChange}
            fields={fields}
            variables={words.variables}
            names={words.names}
            check={checkRoleCondition}
          />
          <p
            role="status"
            data-slot="role-action-open"
            className="m-0 text-sm text-muted-foreground"
          >
            {edit.open ? t('roles.notStored') : ''}
          </p>
        </>
      ) : null}
    </div>
  );
}
