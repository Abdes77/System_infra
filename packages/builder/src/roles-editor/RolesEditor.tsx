// The roles editor (S062): the roles of the workspace, a new role, and for one role its name,
// its grants, a rule per record type (read, create, update, delete, each what the role reaches
// (`ReachPicker.tsx`)) and a choice per field (visible, read-only, hidden). A role for the customers
// of the portal has no grants, and what each of the four reaches is chosen in `portal.tsx`.
// Rules by tag stand for the whole role and per type (`TagRules.tsx`), named actions beside the
// four (`NamedActions.tsx`), and each field says what holds in the end and why (`effective.ts`).
// Every change is one `draftApply` of the whole role; the screen shows it at once. A rule nobody
// changed goes back as it was, and a choice that is not finished is never sent: it holds
// publishing back until it is finished or left (`ReachPicker.tsx`).
import { unitOptions } from '@erp/blocks/fields/units';
import { isPortalRole, type LiveObject, type RoleAudience, type RoleBody } from '@erp/config';
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import { SYSTEM_FIELDS } from '@erp/records/model';
import { Button, Label } from '@erp/ui';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { roleVariables } from '../condition/model.ts';
import type { ConditionField, ConditionLookups, ConditionNames } from '../condition/types.ts';
import { useLoaded } from '../condition/values.tsx';
import { idsIn, treeOf } from '../condition/words.ts';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { LocalizedTextEditor } from '../forms/index.ts';
import { selectClass } from '../forms/parts.tsx';
import { draftModes } from '../page-editor/lookups.ts';
import { PortalNote } from '../portal-notes.tsx';
import { tagsInUse, textValid } from '../schema-editor/model.ts';
import type { BuilderApi } from '../source.ts';
import { CopyRole } from './CopyRole.tsx';
import { batchOps } from './copy.ts';
import { expandedRules, fieldStates, schemaOf } from './effective.ts';
import {
  addRoleOps,
  type FieldAccess,
  featureRefusal,
  fieldAccess,
  GRANT_KEYS,
  type GrantKey,
  grantCatalogKey,
  moveRoleOps,
  ROLE_APPS_FEATURE,
  type RoleObject,
  RULE_ACTIONS,
  rolesOf,
  rulesKeyOn,
  setFieldAccess,
  setGrant,
  updateRoleOps,
  withHomePage,
} from './model.ts';
import { NamedActions, namedKeys } from './NamedActions.tsx';
import {
  AudienceChoice,
  AudienceLine,
  AudienceMark,
  PortalGrants,
  PortalReach,
} from './portal.tsx';
import { PORTAL_FEATURE } from './portal-model.ts';
import { ReachPicker, type ReachType, type ReachWords, useKept } from './ReachPicker.tsx';
import { ruleAt, withRule } from './reach.ts';
import { type RoleNames, TagRules, useSeen, useStateWords } from './TagRules.tsx';

/** The most ids one `people.list` takes (the contract's limit). */
const PEOPLE_AT_ONCE = 100;

interface TypeView extends ReachType {
  key: string;
  name: Record<string, string>;
  fields: (ConditionField & { key: string; name: Record<string, string>; unique: boolean })[];
  /** Every field the words of a stored condition may name, also one no condition is offered. */
  wordFields: readonly ConditionField[];
}

/** `modes`: how each computed field is calculated. No condition can read one of mode `read`. */
function typeViews(
  objects: readonly LiveObject[],
  modes: ReturnType<typeof draftModes>,
  systemName: (id: string) => string,
): TypeView[] {
  const fields = objects.flatMap((o) => (o.kind === 'field' ? [o] : []));
  const types = objects.flatMap((o) => (o.kind === 'record_type' ? [o] : []));
  const singular = new Map(types.map((o) => [o.id as string, o.body.name]));
  return types
    .map((o) => {
      const own = fields
        .filter((f) => f.body.typeId === o.id)
        .sort((a, b) => a.body.order - b.body.order || (a.id < b.id ? -1 : 1));
      const views = own.map((f) => ({
        id: f.id as string,
        key: f.key,
        type: f.body.type,
        name: f.body.name,
        options: f.body.options,
        targetTypeId: f.body.targetTypeId,
        unique: f.body.unique === true,
      }));
      const system = Object.entries(SYSTEM_FIELDS).map(([id, field]) => ({
        id,
        type: field.type,
        name: systemName(id),
        ...(id === 'id' ? { targetTypeId: o.id as string } : {}),
      }));
      return {
        id: o.id as string,
        key: o.key,
        name: o.body.pluralName,
        singular: o.body.name,
        fields: views,
        conditionFields: [...views.filter((f) => modes.get(f.id) !== 'read'), ...system],
        wordFields: [...views, ...system],
        unitFields: own.flatMap((f) =>
          f.body.type === 'orgUnit'
            ? [
                {
                  id: f.id as string,
                  name: f.body.name,
                  creator: f.body.orgUnitDefault === 'creator',
                },
              ]
            : [],
        ),
        linkFields: views.flatMap((f) => {
          const linked = f.type === 'reference' || f.type === 'multiReference';
          const target = linked ? singular.get(f.targetTypeId as string) : undefined;
          return target ? [{ id: f.id, name: f.name, target }] : [];
        }),
      };
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function RolesEditor() {
  const { t, i18n } = useTranslation('builder');
  const { store, roleId, setRoleId, refusedRoles } = useBuilder();
  const prefix = useKeyPrefix();
  const base = useId();
  const refused = new Map(refusedRoles.map((r) => [r.roleId, r.sentence]));
  const roles = useMemo(() => rolesOf(store.objects), [store.objects]);
  const { t: tr } = useTranslation('records');
  const types = useKept(
    useMemo(
      () => typeViews(store.objects, draftModes(store.state), (id) => tr(`list.system.${id}`)),
      [store.objects, store.state, i18n.language],
    ),
  );
  const role = roles.find((r) => r.id === roleId);
  const nameOf = (r: RoleObject) => text(r.body.name, i18n.language) || r.key;

  return (
    <div data-slot="roles-editor" className="grid gap-4 lg:grid-cols-[14rem_1fr]">
      <nav aria-label={t('roles.list')} data-slot="role-list" className="flex flex-col gap-1">
        <h2 className="m-0 text-lg font-semibold">{t('roles.title')}</h2>
        {roles.map((r) => {
          const mark = `${base}-${r.id}`;
          return (
            <div key={r.id} className="flex flex-col">
              <Button
                type="button"
                size="sm"
                variant={r.id === roleId ? 'secondary' : 'ghost'}
                className="h-auto min-h-8 flex-wrap justify-start py-1 text-start whitespace-normal"
                data-role-key={r.key}
                aria-current={r.id === roleId ? 'true' : undefined}
                aria-describedby={
                  !refused.has(r.id)
                    ? undefined
                    : r.id === roleId
                      ? `${mark} ${base}-refusal`
                      : mark
                }
                onClick={() => setRoleId(r.id)}
              >
                {nameOf(r)}
                {isPortalRole(r.body) ? ' ' : null}
                <AudienceMark audience={r.body.audience} />
              </Button>
              {refused.has(r.id) ? (
                <span id={mark} data-slot="role-mark" className="px-3 text-xs text-destructive">
                  {t('roles.refused.mark')}
                </span>
              ) : null}
            </div>
          );
        })}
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
        // A discard starts the role anew: what was half typed goes, the stored rules stand there.
        <RoleDetail
          key={`${role.id}:${store.discards}`}
          role={role}
          roles={roles}
          types={types}
          refusal={refused.get(role.id)}
          refusalId={`${base}-refusal`}
          onCopied={setRoleId}
        />
      ) : (
        <p className="text-sm text-muted-foreground">{t('roles.choose')}</p>
      )}
    </div>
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
  /** The sentence for a change refused because its feature is off by now. */
  const [problem, setProblem] = useState<string | null>(null);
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
      setProblem(null);
      const refusal = (error: unknown) => {
        const key = featureRefusal(error);
        if (key === undefined) return false;
        setProblem(key);
      };
      void store.applyOps(updateRoleOps(role, next), refusal).then((ok) => {
        inflight.current -= 1;
        if (!ok && inflight.current === 0) setRefused((n) => n + 1);
      });
    },
    [store, role],
  );
  return [body, change, problem] as const;
}

function RoleDetail({
  role,
  roles,
  types,
  refusal,
  refusalId,
  onCopied,
}: {
  role: RoleObject;
  roles: readonly RoleObject[];
  types: readonly TypeView[];
  /** Why the server refused this role last. */
  refusal: string | undefined;
  refusalId: string;
  onCopied(id: string): void;
}) {
  const { t } = useTranslation('builder');
  const { store, features } = useBuilder();
  const [body, change, problem] = useRoleBody(role);
  const portal = isPortalRole(body);
  const rulesOn = rulesKeyOn(features, portal);
  const tagsOn = features.includes('access.tags');
  const names = useRoleNames(body.rules, types);
  const schema = useMemo(() => schemaOf(store.objects), [store.objects]);
  const tags = useSeen(useMemo(() => tagsInUse(store.objects), [store.objects])).sort();
  const labels = useLabels(types);
  // Only their number is read, for the button of each record type: tags count as entries do.
  const expanded = useMemo(
    () => (schema ? expandedRules(schema, role.id, body) : body.rules),
    [schema, role.id, body],
  );
  const bodies = [...roles.filter((r) => r.id !== role.id).map((r) => r.body), body];
  return (
    <div data-slot="role-work" data-role-key={role.key} className="flex flex-col gap-4">
      {refusal ? (
        <p
          id={refusalId}
          role="alert"
          data-slot="role-refusal"
          className="m-0 text-sm text-destructive"
        >
          {refusal}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" data-slot="role-refused" className="m-0 text-sm text-destructive">
          {t(problem)}
        </p>
      ) : null}
      <section className="flex flex-col gap-3 rounded-md border p-3">
        <LocalizedTextEditor
          label={t('roles.name')}
          value={body.name}
          onChange={(name) => change({ ...body, name }, textValid(name))}
        />
        <AudienceLine audience={body.audience} />
        {portal ? (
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
      <section className="flex flex-col gap-2 rounded-md border p-3">
        <TagRules
          roleId={role.id}
          body={body}
          tags={tags}
          schema={schema}
          names={labels}
          editable={tagsOn}
          onBody={change}
        />
      </section>
      <h3 className="m-0 text-base font-medium">{t('roles.rules')}</h3>
      <p className="m-0 text-sm text-muted-foreground">{t('roles.rulesHint')}</p>
      {names.unitsFailed ? (
        <div
          role="alert"
          data-slot="role-units-failed"
          className="flex flex-wrap items-center gap-2"
        >
          <p className="m-0 text-sm text-destructive">{t('roles.reach.unitsFailed')}</p>
          <Button type="button" variant="outline" onClick={names.retry}>
            {t('condition.tryAgain')}
          </Button>
        </div>
      ) : null}
      {types.map((type) => (
        <TypeRules
          key={type.id}
          roleId={role.id}
          type={type}
          portal={portal}
          rulesOn={rulesOn}
          tagsOn={tagsOn}
          names={names}
          labels={labels}
          body={body}
          schema={schema}
          tags={tags}
          limited={Object.keys(expanded[type.id]?.fields ?? {}).length}
          actionKeys={namedKeys(bodies, type.id)}
          onBody={change}
        />
      ))}
    </div>
  );
}

/** The names of the fields and record types, for the words about them. */
function useLabels(types: readonly TypeView[]): RoleNames {
  const { t, i18n } = useTranslation('builder');
  const lang = i18n.language;
  return useMemo(() => {
    const type = new Map(types.map((x) => [x.id, text(x.name, lang) || x.key]));
    const field = new Map(
      types.flatMap((x) => x.fields.map((f) => [f.id, text(f.name, lang) || f.key] as const)),
    );
    return {
      field: (id) => field.get(id) ?? t('condition.gone.field'),
      type: (id) => type.get(id) ?? t('roles.why.goneType'),
    };
  }, [types, lang, t]);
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

/** The member variables a portal user never has: no unit, group or colleague (delegation.ts). */
const MEMBER_VARIABLES: ReadonlySet<string> = new Set([
  'user.orgUnits',
  'user.orgUnitsBelow',
  'user.primaryOrgUnit',
  'user.colleagues',
]);

/**
 * The variables and names of a record type's conditions. A portal role offers no member variable
 * and a member's role not the portal record; without the rules' key no role variable is offered.
 * A stored one is always said in words.
 */
function useConditionNames(
  type: TypeView,
  portal: boolean,
  rulesOn: boolean,
  units: Readonly<Record<string, string>>,
  people: Readonly<Record<string, string>>,
): ReachWords {
  const { t, i18n } = useTranslation('builder');
  const lang = i18n.language;
  const offered = useMemo(() => {
    const all = roleVariables((key) => t(key)).map((v) =>
      portal && MEMBER_VARIABLES.has(v.name) ? { ...v, mayBeEmpty: true, fits: () => false } : v,
    );
    return {
      wordVariables: all,
      variables: all
        .filter((v) => portal || v.name !== 'user.portalRecord')
        .map((v) =>
          !rulesOn && v.name !== 'user.id' && v.name !== 'now' ? { ...v, fits: () => false } : v,
        ),
    };
  }, [t, lang, portal, rulesOn]);
  const names = useMemo<ConditionNames>(
    () => ({
      fields: Object.fromEntries(
        type.wordFields.map((f) => [
          f.id,
          {
            name:
              typeof f.name === 'string' ? f.name : text(f.name, lang) || t('condition.gone.field'),
            type: f.type,
            ...(f.targetTypeId === undefined ? {} : { targetTypeId: f.targetTypeId }),
            options: Object.fromEntries(
              (f.options ?? []).map((o) => [o.id, text(o.label ?? {}, lang) || o.id]),
            ),
          },
        ]),
      ),
      variables: Object.fromEntries(offered.wordVariables.map((v) => [v.name, v.label])),
      units,
      people,
    }),
    [type, t, lang, offered, units, people],
  );
  return useMemo(() => ({ ...offered, names }), [offered, names]);
}

// ---------- the units and people the words and lines name ----------

type OrgUnit = Awaited<ReturnType<NonNullable<BuilderApi['org']>['unitsList']>>['units'][number];

/** Asked once per open builder; a failed answer is forgotten, so it can be asked again. */
const unitAnswers = new WeakMap<object, Promise<readonly OrgUnit[]>>();

function useUnits() {
  const { api, features } = useBuilder();
  const org = features.includes('org.units') ? api.org : undefined;
  const [answer, setAnswer] = useState<{ units?: readonly OrgUnit[]; failed: boolean }>({
    failed: false,
  });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!org || again < 0) return;
    let current = true;
    let asked = unitAnswers.get(api);
    if (!asked) {
      asked = Promise.resolve(org.unitsList()).then((r) => r.units);
      unitAnswers.set(api, asked);
    }
    asked.then(
      (units) => current && setAnswer({ units, failed: false }),
      () => {
        unitAnswers.delete(api);
        if (current) setAnswer({ failed: true });
      },
    );
    return () => {
      current = false;
    };
  }, [api, org !== undefined, again]);
  return {
    units: org ? answer.units : undefined,
    failed: org !== undefined && answer.failed,
    /** There is a list to ask for, and it is not here (yet). */
    missing: org !== undefined && answer.units === undefined,
    retry: () => {
      setAnswer({ failed: false });
      setAgain((n) => n + 1);
    },
  };
}

/** The names of units and people for the role's stored conditions, and the lines' lookups. */
function useRoleNames(rules: RoleBody['rules'], types: readonly TypeView[]) {
  const { t, i18n } = useTranslation('builder');
  const lang = i18n.language;
  const { api, features } = useBuilder();
  const loaded = useUnits();
  const directory = features.includes('core') ? api.people : undefined;
  const people = useMemo<ConditionLookups['people']>(
    () =>
      directory && {
        search: async (query) => (await directory.list(query === '' ? {} : { query })).people,
        names: async (ids) => {
          const found: Record<string, string> = {};
          for (let at = 0; at < ids.length; at += PEOPLE_AT_ONCE) {
            const { people: some } = await directory.list({
              ids: ids.slice(at, at + PEOPLE_AT_ONCE),
            });
            for (const p of some) found[p.id] = p.name;
          }
          return found;
        },
      },
    [directory !== undefined, api],
  );
  // Kept while it is the same: every condition editor gets the names made from it.
  const wantedNow = useMemo(() => {
    const units = new Set<string>();
    const ids = new Set<string>();
    for (const type of types) {
      const fields = Object.fromEntries(
        type.wordFields.map((f) => [f.id, { name: '', type: f.type }]),
      );
      const named = Object.keys(rules[type.id]?.actions ?? {}).map((key) => `actions.${key}`);
      for (const action of [...RULE_ACTIONS, ...named]) {
        const when = (ruleAt(rules, type.id, action) as { when?: unknown } | undefined)?.when;
        if (when === undefined) continue;
        const found = idsIn(treeOf(when), fields);
        for (const id of found.units) units.add(id);
        for (const id of found.people) ids.add(id);
      }
    }
    return { units: [...units], people: [...ids] };
  }, [rules, types]);
  const wanted = useKept(wantedNow);
  const persons = useLoaded(wanted.people, people?.names);
  const tree = useMemo(
    () =>
      loaded.units &&
      unitOptions(loaded.units, lang).map(({ id, name, depth, archived }) => ({
        id,
        label: text(name, lang),
        depth,
        archived,
      })),
    [loaded.units, lang],
  );
  const unitNames = useMemo(
    () =>
      Object.fromEntries(
        tree
          ? tree.map((u) => [
              u.id,
              u.archived ? t('condition.archived', { name: u.label }) : u.label,
            ])
          : loaded.missing
            ? wanted.units.map((id) => [id, t('condition.namesFailed')])
            : [],
      ),
    [tree, loaded.missing, wanted.units, t],
  );
  const peopleNames = useMemo(
    () =>
      Object.fromEntries(
        wanted.people.flatMap((id) => {
          const name = persons.names[id];
          if (name) return [[id, name]];
          return people && persons.state(id) !== 'done' ? [[id, t('condition.namesFailed')]] : [];
        }),
      ),
    [wanted.people, persons.names, people, t],
  );
  const lookups = useMemo<ConditionLookups>(
    () => ({ ...(tree ? { units: tree } : {}), ...(people ? { people } : {}) }),
    [tree, people],
  );
  return { lookups, unitNames, peopleNames, unitsFailed: loaded.failed, retry: loaded.retry };
}

function TypeRules({
  roleId,
  type,
  portal,
  rulesOn,
  tagsOn,
  names,
  labels,
  body,
  schema,
  tags,
  limited,
  actionKeys,
  onBody,
}: {
  roleId: string;
  type: TypeView;
  portal: boolean;
  rulesOn: boolean;
  tagsOn: boolean;
  names: ReturnType<typeof useRoleNames>;
  labels: RoleNames;
  body: RoleBody;
  schema: ReturnType<typeof schemaOf>;
  /** The workspace's own tags. */
  tags: readonly string[];
  /** How many fields the role's entries and tag rules limit. */
  limited: number;
  /** The named actions besides `export` that a role has for this type. */
  actionKeys: readonly string[];
  onBody(body: RoleBody): void;
}) {
  const { t, i18n } = useTranslation('builder');
  const { features } = useBuilder();
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const name = text(type.name, i18n.language) || type.key;
  const base = useId();
  const { rules } = body;
  const onRules = (next: RoleBody['rules']) => onBody({ ...body, rules: next });
  const warns = portal && features.includes(PORTAL_FEATURE);
  const writes = rules[type.id]?.create?.allow === true || rules[type.id]?.update?.allow === true;
  // What is said of customers who write goes by what a field is for them in the end.
  const asksStates = fieldsOpen || (portal && writes);
  const states = useMemo(
    () => (asksStates && schema ? fieldStates(schema, roleId, body, type.id) : undefined),
    [asksStates, schema, roleId, body, type.id],
  );
  /** Whatever closes it: its own choice, a tag, a formula. Without a schema, its own choice. */
  const accessOf = (fieldId: string): FieldAccess | 'visible' =>
    states?.get(fieldId)?.access ?? fieldAccess(rules, type.id, fieldId);
  // A customer who may write can try values: only a field they can write tells them anything.
  const tried =
    warns && writes ? type.fields.filter((f) => f.unique && accessOf(f.id) === 'visible') : [];
  const wordsOf = useStateWords(labels);
  const words = useConditionNames(type, portal, rulesOn, names.unitNames, names.peopleNames);
  return (
    <section
      data-slot="role-type"
      data-type-key={type.key}
      className="flex flex-col gap-3 rounded-md border p-3"
    >
      <h4 className="m-0 text-sm font-semibold">{name}</h4>
      <div className="grid gap-3 md:grid-cols-2">
        {RULE_ACTIONS.map((action) =>
          portal ? (
            <PortalReach
              key={action}
              action={action}
              typeName={name}
              roleId={roleId}
              type={type}
              words={words}
              lookups={names.lookups}
              rulesOn={rulesOn}
              rules={rules}
              accessOf={accessOf}
              onRules={onRules}
            />
          ) : (
            <ReachPicker
              key={action}
              action={action}
              actionName={t(`roles.action.${action}`)}
              typeName={name}
              roleId={roleId}
              type={type}
              words={words}
              lookups={names.lookups}
              portal={false}
              rulesOn={rulesOn}
              rule={ruleAt(rules, type.id, action)}
              onRule={(change) => onRules(withRule(rules, type.id, action, change))}
            />
          ),
        )}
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
      {rulesOn && !portal && type.unitFields.length === 0 ? (
        <p data-slot="role-no-unit-field" className="m-0 text-sm text-muted-foreground">
          {t('roles.reach.noUnitField', { type: name })}
        </p>
      ) : null}
      <div>
        <Button
          type="button"
          variant="outline"
          aria-expanded={fieldsOpen}
          onClick={() => setFieldsOpen(!fieldsOpen)}
        >
          {t('roles.fields', { limited })}
        </Button>
      </div>
      {fieldsOpen ? (
        <TagRules
          type={{ id: type.id, name }}
          roleId={roleId}
          body={body}
          tags={tags}
          schema={schema}
          names={labels}
          editable={tagsOn}
          onBody={onBody}
        />
      ) : null}
      {fieldsOpen ? (
        <ul data-slot="role-fields" className="m-0 flex list-none flex-col gap-2 p-0">
          {type.fields.length === 0 ? (
            <li className="text-sm text-muted-foreground">{t('roles.noFields')}</li>
          ) : null}
          {type.fields.map((f) => {
            const fieldName = text(f.name, i18n.language) || f.key;
            const state = states?.get(f.id);
            return (
              <li
                key={f.id}
                data-field-key={f.key}
                className="flex flex-col gap-1 sm:flex-row sm:items-center"
              >
                <span className="flex min-w-0 flex-1 flex-col text-sm">
                  <span className="break-words">{fieldName}</span>
                  {state ? (
                    <span
                      id={`${base}-${f.id}`}
                      data-slot="role-field-state"
                      className="text-xs text-muted-foreground"
                    >
                      {wordsOf(state)}
                    </span>
                  ) : null}
                </span>
                <select
                  className={`${selectClass} sm:w-auto`}
                  aria-describedby={state ? `${base}-${f.id}` : undefined}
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
      <NamedActions
        roleId={roleId}
        type={type}
        typeName={name}
        words={words}
        lookups={names.lookups}
        portal={portal}
        rulesOn={rulesOn}
        rules={rules}
        keys={actionKeys}
        onRules={onRules}
      />
    </section>
  );
}
