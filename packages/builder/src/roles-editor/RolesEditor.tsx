// The roles editor (S062): the roles of the workspace, a new role, and for one role its name,
// its grants, a rule per record type (read, create, update, delete, each for every record, for
// own records only or under a condition) and a choice per field (visible, read-only, hidden).
// Every change is one `draftApply` of the whole role; the screen shows it at once.
import type { LiveObject, RoleAudience, RoleBody } from '@erp/config';
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { Button, Label } from '@erp/ui';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import {
  ExprEditor,
  FormLookupsProvider,
  LocalizedTextEditor,
  TypeScopeProvider,
} from '../forms/index.ts';
import { selectClass } from '../forms/parts.tsx';
import { draftModes, lookupsOf } from '../page-editor/lookups.ts';
import { PortalNote } from '../portal-notes.tsx';
import { textValid } from '../schema-editor/model.ts';
import { CopyRole } from './CopyRole.tsx';
import { batchOps } from './copy.ts';
import {
  type ActionMode,
  actionMode,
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
  setActionMode,
  setActionWhen,
  setFieldAccess,
  setGrant,
  updateRoleOps,
  withHomePage,
} from './model.ts';
import {
  AudienceChoice,
  AudienceLine,
  AudienceMark,
  PortalGrants,
  PortalReach,
} from './portal.tsx';
import { PORTAL_FEATURE } from './portal-model.ts';

interface TypeView {
  id: string;
  key: string;
  name: Record<string, string>;
  fields: { id: string; key: string; name: Record<string, string>; unique: boolean }[];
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
          name: f.body.name,
          unique: f.body.unique === true,
        })),
    }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function RolesEditor() {
  const { t, i18n } = useTranslation('builder');
  const { store } = useBuilder();
  const prefix = useKeyPrefix();
  const roles = useMemo(() => rolesOf(store.objects), [store.objects]);
  const types = useMemo(() => typeViews(store.objects), [store.objects]);
  // A field calculated when shown is not offered in a condition: no condition can read it.
  const lookups = useMemo(() => {
    const modes = draftModes(store.state);
    return lookupsOf(store.objects.filter((o) => modes.get(o.id) !== 'read'));
  }, [store.objects, store.state]);
  const [roleId, setRoleId] = useState<string | null>(null);
  const role = roles.find((r) => r.id === roleId);
  const nameOf = (r: RoleObject) => text(r.body.name, i18n.language) || r.key;

  return (
    <FormLookupsProvider lookups={lookups}>
      <div data-slot="roles-editor" className="grid gap-4 lg:grid-cols-[14rem_1fr]">
        <nav aria-label={t('roles.list')} data-slot="role-list" className="flex flex-col gap-1">
          <h2 className="m-0 text-lg font-semibold">{t('roles.title')}</h2>
          {roles.map((r) => (
            <Button
              key={r.id}
              type="button"
              size="sm"
              variant={r.id === roleId ? 'secondary' : 'ghost'}
              className="h-auto min-h-8 flex-wrap justify-start py-1 text-start whitespace-normal"
              data-role-key={r.key}
              aria-current={r.id === roleId ? 'true' : undefined}
              onClick={() => setRoleId(r.id)}
            >
              {nameOf(r)} <AudienceMark audience={r.body.audience} />
            </Button>
          ))}
          <NewRole
            onCreate={async (name, audience) => {
              const id = newId();
              const ok = await store.applyOps(
                addRoleOps({ id, name, audience }, new Set(roles.map((r) => r.key)), prefix),
              );
              if (ok) setRoleId(id);
              return ok;
            }}
          />
        </nav>
        {role ? (
          <RoleDetail key={role.id} role={role} roles={roles} types={types} onCopied={setRoleId} />
        ) : (
          <p className="text-sm text-muted-foreground">{t('roles.choose')}</p>
        )}
      </div>
    </FormLookupsProvider>
  );
}

function NewRole({
  onCreate,
}: {
  onCreate(name: Record<string, string>, audience: RoleAudience): Promise<boolean>;
}) {
  const { t } = useTranslation('builder');
  const portal = useBuilder().features.includes(PORTAL_FEATURE);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<Record<string, string>>({ en: '' });
  const [audience, setAudience] = useState<RoleAudience>('members');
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
      {portal ? <AudienceChoice value={audience} onChange={setAudience} /> : null}
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!textValid(name)}
          onClick={async () => {
            if (await onCreate(name, portal ? audience : 'members')) {
              setName({ en: '' });
              setAudience('members');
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
  const forPortal = body.audience === 'portal';
  return (
    <div data-slot="role-work" data-role-key={role.key} className="flex flex-col gap-4">
      <section className="flex flex-col gap-3 rounded-md border p-3">
        <LocalizedTextEditor
          label={t('roles.name')}
          value={body.name}
          onChange={(name) => change({ ...body, name }, textValid(name))}
        />
        <AudienceLine audience={body.audience} />
        {forPortal ? (
          <PortalGrants body={body} change={change} />
        ) : (
          <fieldset
            data-slot="role-grants"
            className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0"
          >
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
        )}
      </section>
      <RoleApp role={role} roles={roles} body={body} change={change} onCopied={onCopied} />
      <h3 className="m-0 text-base font-medium">{t('roles.rules')}</h3>
      <p className="m-0 text-sm text-muted-foreground">{t('roles.rulesHint')}</p>
      {types.map((type) => (
        <TypeRules
          key={type.id}
          type={type}
          forPortal={forPortal}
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

function TypeRules({
  type,
  forPortal,
  rules,
  onRules,
}: {
  type: TypeView;
  forPortal: boolean;
  rules: RoleBody['rules'];
  onRules(rules: RoleBody['rules']): void;
}) {
  const { t, i18n } = useTranslation('builder');
  const { features } = useBuilder();
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const name = text(type.name, i18n.language) || type.key;
  const Reach = forPortal ? PortalReach : ActionRule;
  const hiddenCount = Object.keys(rules[type.id]?.fields ?? {}).length;
  const warns = forPortal && features.includes(PORTAL_FEATURE);
  // A customer who may write can try values: only a field they can write tells them anything.
  const tried =
    warns && (rules[type.id]?.create?.allow || rules[type.id]?.update?.allow)
      ? type.fields.filter((f) => f.unique && fieldAccess(rules, type.id, f.id) === 'visible')
      : [];
  return (
    <TypeScopeProvider value={type.id}>
      <section
        data-slot="role-type"
        data-type-key={type.key}
        className="flex flex-col gap-3 rounded-md border p-3"
      >
        <h4 className="m-0 text-sm font-semibold">{name}</h4>
        <div className="grid gap-3 md:grid-cols-2">
          {RULE_ACTIONS.map((action) => (
            <Reach
              key={action}
              action={action}
              typeName={name}
              typeId={type.id}
              rules={rules}
              onRules={onRules}
            />
          ))}
        </div>
        {warns ? (
          <PortalNote>
            {tried.length > 0
              ? t('portal.unique', {
                  fields: tried.map((f) => text(f.name, i18n.language) || f.key).join(', '),
                })
              : ''}
          </PortalNote>
        ) : null}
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
    </TypeScopeProvider>
  );
}

function ActionRule({
  action,
  typeName,
  typeId,
  rules,
  onRules,
}: {
  action: RuleAction;
  typeName: string;
  typeId: string;
  rules: RoleBody['rules'];
  onRules(rules: RoleBody['rules']): void;
}) {
  const { t } = useTranslation('builder');
  const rule = rules[typeId]?.[action];
  const mode = actionMode(rule);
  // "A condition" with no rule in it yet looks like "every record" in the data.
  const [asCondition, setAsCondition] = useState(false);
  const shown: ActionMode = mode === 'all' && asCondition ? 'condition' : mode;
  const actionName = t(`roles.action.${action}`);
  return (
    <div data-slot="role-action" data-action={action} className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{actionName}</span>
      <select
        className={selectClass}
        aria-label={t('roles.actionLabel', { action: actionName, type: typeName })}
        value={shown}
        onChange={(e) => {
          const next = e.target.value as ActionMode;
          setAsCondition(next === 'condition');
          onRules(setActionMode(rules, typeId, action, next));
        }}
      >
        <option value="none">{t('roles.mode.none')}</option>
        <option value="all">{t('roles.mode.all')}</option>
        <option value="own">{t('roles.mode.own')}</option>
        <option value="condition">{t('roles.mode.condition')}</option>
      </select>
      {shown === 'condition' ? (
        <ExprEditor
          label={t('roles.condition', { action: actionName, type: typeName })}
          value={rule?.when as Expr | undefined}
          onChange={(when) => onRules(setActionWhen(rules, typeId, action, when))}
        />
      ) : null}
    </div>
  );
}
