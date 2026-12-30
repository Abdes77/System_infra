// The parts of the roles editor for the customers of the portal: for whom a new role is, the mark
// and the sentence of a role that is there, what stands in place of the permissions, and what an
// action of such a role reaches.
import type { RoleAudience, RoleBody } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { Badge, Button } from '@erp/ui';
import { useId, useMemo, useRef, useState } from 'react';
import { ReachAll } from '../condition/ConditionWords.tsx';
import { roleVariables } from '../condition/model.ts';
import { treeOf } from '../condition/words.ts';
import { useBuilder } from '../context.tsx';
import { ExprEditor } from '../forms/index.ts';
import { selectClass } from '../forms/parts.tsx';
import {
  fieldAccess,
  GRANT_KEYS,
  grantCatalogKey,
  type RoleRules,
  type RuleAction,
} from './model.ts';
import {
  LINKS_MAX,
  linkFieldsOf,
  linkOpens,
  mayLink,
  PORTAL_FEATURE,
  REACHES,
  type Reach,
  reachOf,
  setReach,
  setReachWhen,
  withoutGrants,
} from './portal-model.ts';

const VARIABLES = roleVariables((key) => key);

/** For whom a new role is. */
export function AudienceChoice({
  value,
  onChange,
}: {
  value: RoleAudience;
  onChange(value: RoleAudience): void;
}) {
  const { t } = useTranslation('builder');
  const id = useId();
  const choices = [
    ['members', t('roles.portal.members')],
    ['portal', t('roles.portal.customers')],
  ] as const;
  return (
    <fieldset
      data-slot="role-audience"
      aria-describedby={`${id}-once`}
      className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0"
    >
      <legend className="mb-1 text-sm font-medium">{t('roles.portal.who')}</legend>
      {choices.map(([audience, label]) => (
        <label key={audience} className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name={id}
            value={audience}
            checked={value === audience}
            className="size-4 shrink-0 accent-primary"
            onChange={() => onChange(audience)}
          />
          {label}
        </label>
      ))}
      <p id={`${id}-once`} className="m-0 text-xs text-muted-foreground">
        {t('roles.portal.once')}
      </p>
    </fieldset>
  );
}

/** The mark of a role for customers; nothing for a role of members. */
export function AudienceMark({ audience }: { audience: RoleAudience | undefined }) {
  const { t } = useTranslation('builder');
  return audience === 'portal' ? (
    <Badge variant="outline" data-slot="role-portal-mark">
      {t('roles.portal.mark')}
    </Badge>
  ) : null;
}

/** Who holds a role, once it is made. A company without the portal is told of portal roles alone. */
export function AudienceLine({ audience }: { audience: RoleAudience | undefined }) {
  const { t } = useTranslation('builder');
  const { features } = useBuilder();
  const portal = audience === 'portal';
  if (!portal && !features.includes(PORTAL_FEATURE)) return null;
  return (
    <p data-slot="role-held-by" className="m-0 text-sm text-muted-foreground">
      {t(portal ? 'roles.portal.heldByCustomers' : 'roles.portal.heldByMembers')}
    </p>
  );
}

/**
 * In place of the permissions of a role for customers. The draft refuses such a role as long as one
 * permission is stored in it, so all of them go at once.
 */
export function PortalGrants({ body, change }: { body: RoleBody; change(next: RoleBody): void }) {
  const { t } = useTranslation('builder');
  const sentence = useRef<HTMLParagraphElement>(null);
  const names = GRANT_KEYS.filter((key) => body.grants[key] === true).map((key) =>
    t(`roles.grant.${grantCatalogKey(key)}`),
  );
  return (
    <div data-slot="role-no-grants" className="flex flex-col gap-2 text-sm">
      <p ref={sentence} tabIndex={-1} className="m-0 outline-none">
        {t('roles.portal.noGrants')}
      </p>
      {names.length > 0 ? (
        <div data-slot="role-stored-grants" className="flex flex-wrap items-center gap-2">
          <span className="text-destructive">
            {t('roles.portal.grants', { names: names.join(', ') })}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              // The button goes with the line: the focus moves to what stays.
              sentence.current?.focus();
              change(withoutGrants(body));
            }}
          >
            {t('roles.portal.takeAway')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** What one action of a role for customers reaches on one record type. */
export function PortalReach({
  action,
  typeName,
  typeId,
  rules,
  onRules,
}: {
  action: RuleAction;
  typeName: string;
  typeId: string;
  rules: RoleRules;
  onRules(rules: RoleRules): void;
}) {
  const { t, i18n } = useTranslation('builder');
  const { store, features } = useBuilder();
  const id = useId();
  const links = useMemo(() => linkFieldsOf(store.objects, typeId), [store.objects, typeId]);
  // Chosen, and nothing written yet: a link without its field, a condition without its first line.
  const [begun, setBegun] = useState<'linked' | 'condition' | null>(null);
  const rule = rules[typeId]?.[action];
  const stored = reachOf(rule);
  // A condition emptied on a rule with links leaves the links: its editor stays open.
  const shown =
    begun !== null && (stored === 'none' || (stored === 'linked' && begun === 'condition'))
      ? begun
      : stored;
  const actionName = t(`roles.action.${action}`);
  const nameOf = (name: Record<string, string>, key = '') => text(name, i18n.language) || key;

  const send = (next: RoleRules) => {
    if (JSON.stringify(next) !== JSON.stringify(rules)) onRules(next);
  };
  const offered = REACHES.filter((reach) => {
    if (reach === shown) return true;
    if (reach === 'record') return mayLink(features);
    return reach !== 'linked' || (mayLink(features) && links.length > 0);
  });

  const chosen = shown === 'linked' ? (rule?.via ?? []).map((entry) => entry.field) : [];
  const gone = chosen.filter((field) => !links.some((link) => link.id === field));
  const boxes = [
    ...links.map((link) => ({ id: link.id, label: nameOf(link.name, link.key) })),
    ...gone.map((field) => ({ id: field, label: t('roles.portal.linkGone') })),
  ];
  const toggle = (field: string, on: boolean) => {
    // The last one taken away: the choice stays, and what it still needs is said.
    setBegun('linked');
    const next = on ? [...chosen, field] : chosen.filter((other) => other !== field);
    send(setReach(rules, typeId, action, 'linked', next));
  };

  /** One sentence each: what the choice means that its name does not say. */
  const notes: string[] = [];
  if (shown === 'all') {
    const type = store.objects.find((o) => o.id === typeId);
    const one = type?.kind === 'record_type' ? nameOf(type.body.name, type.key) : typeName;
    notes.push(t(`roles.portal.every.${action}`, { type: one }));
  }
  if (shown === 'record' && action === 'create') notes.push(t('roles.portal.recordCreate'));
  if (shown === 'linked') {
    const used = links.filter((link) => chosen.includes(link.id));
    if (chosen.length === 0) notes.push(t('roles.portal.linkNone'));
    if (chosen.length >= LINKS_MAX) notes.push(t('roles.portal.linkMax', { max: LINKS_MAX }));
    for (const link of used) {
      if (linkOpens(rules, link.target.id)) continue;
      const values = { field: nameOf(link.name, link.key), type: nameOf(link.target.name) };
      notes.push(t('roles.portal.linkClosed', values));
    }
    if (action === 'create' && used.length > 0) {
      const open = used.filter((link) => fieldAccess(rules, typeId, link.id) === 'visible');
      if (open.length > 0) notes.push(t('roles.portal.linkCreate'));
      for (const link of used) {
        if (open.includes(link)) continue;
        notes.push(t('roles.portal.linkCreateLimited', { field: nameOf(link.name, link.key) }));
      }
    }
  }
  if (shown === 'condition') {
    if (stored === 'none') notes.push(t('roles.portal.conditionNone'));
    if (rule?.via !== undefined) notes.push(t('roles.portal.conditionLinks'));
  }

  return (
    <div data-slot="role-action" data-action={action} className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-medium">{actionName}</span>
      <select
        className={selectClass}
        aria-label={t('roles.actionLabel', { action: actionName, type: typeName })}
        aria-describedby={`${id}-notes`}
        value={shown}
        onChange={(e) => {
          const next = e.target.value as Reach;
          setBegun(next === 'linked' || next === 'condition' ? next : null);
          // One field to go through is no choice, and links the rule is left with stay.
          const [only, second] = links;
          const had = stored === 'linked' ? (rule?.via ?? []).map((entry) => entry.field) : [];
          const fields = had.length === 0 && only && !second ? [only.id] : had;
          send(setReach(rules, typeId, action, next, fields));
        }}
      >
        {offered.map((reach) => (
          <option key={reach} value={reach}>
            {t(`roles.portal.reach.${reach}`)}
          </option>
        ))}
      </select>
      {shown === 'linked' ? (
        <fieldset data-slot="role-links" className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
          <legend className="sr-only">
            {t('roles.portal.links', { action: actionName, type: typeName })}
          </legend>
          {boxes.map((box) => (
            <label key={box.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                value={box.id}
                checked={chosen.includes(box.id)}
                disabled={chosen.length >= LINKS_MAX && !chosen.includes(box.id)}
                onChange={(e) => toggle(box.id, e.target.checked)}
              />
              {box.label}
            </label>
          ))}
        </fieldset>
      ) : null}
      {shown === 'condition' ? (
        <ExprEditor
          label={t('roles.condition', { action: actionName, type: typeName })}
          value={rule?.when as Expr | undefined}
          onChange={(when) => {
            setBegun('condition');
            send(setReachWhen(rules, typeId, action, when));
          }}
        />
      ) : null}
      <div
        id={`${id}-notes`}
        aria-live="polite"
        data-slot="role-reach-notes"
        className="flex flex-col gap-1 text-xs text-muted-foreground"
      >
        {[...new Set(notes)].map((note) => (
          <p key={note} className="m-0">
            {note}
          </p>
        ))}
        {/* With links the condition only narrows them: nobody reaches every record. */}
        {shown === 'condition' && rule?.when !== undefined && rule.via === undefined ? (
          <ReachAll node={treeOf(rule.when)} variables={VARIABLES} />
        ) : null}
      </div>
    </div>
  );
}
