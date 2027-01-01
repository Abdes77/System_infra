// What one action of one record type reaches, chosen from a list in words (TUI02S07b): not
// allowed, every record, own records, units, colleagues, links, the portal user's record or a
// condition. A rule none of these stand for is shown in words and kept until it is replaced.
// Without `access.rules` a rule that uses it is words only: the server refuses even its removal.
// A choice that is not finished (a condition, a unit field, a link) is never sent and holds
// publishing back (`reach.ts`, the hold of TUI02S07a). A named action (TUI02S08a) is chosen in the
// same way; for `export` no rule at all is a choice of its own, "As reading".
import { accessRuleUnits, parseRoleCondition } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { Button } from '@erp/ui';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConditionEditor } from '../condition/ConditionEditor.tsx';
import { ConditionWords, WordsVariables } from '../condition/ConditionWords.tsx';
import { same, toLines } from '../condition/model.ts';
import type {
  ConditionChange,
  ConditionField,
  ConditionLookups,
  ConditionNames,
  ConditionVariable,
} from '../condition/types.ts';
import { reachAllBy, treeOf } from '../condition/words.ts';
import { useBuilder } from '../context.tsx';
import { selectClass } from '../forms/parts.tsx';
import { LINKS_MAX, PORTAL_RECORD } from './portal-model.ts';
import { type Reach, type RuleChange, reachOf, ruleOf } from './reach.ts';

/** The actions `roles.reach.linkedRule` has a sentence of its own for. */
const LINKED_RULES: ReadonlySet<string> = new Set(['read', 'create', 'update', 'delete']);

export interface UnitFieldView {
  id: string;
  name: Record<string, string>;
  /** A new record starts with the creator's unit (`orgUnitDefault`). */
  creator: boolean;
}
export interface LinkFieldView {
  id: string;
  name: Record<string, string>;
  /** The singular name of the record type the field leads to. */
  target: Record<string, string>;
}

/** What the picker needs of a record type. */
export interface ReachType {
  id: string;
  /** The singular name. */
  singular: Record<string, string>;
  /**
   * Every field a condition may name: the type's own but those calculated when shown, then the
   * system fields.
   */
  conditionFields: readonly ConditionField[];
  unitFields: readonly UnitFieldView[];
  linkFields: readonly LinkFieldView[];
}

/** The variables and names of the conditions of one record type, for one role. */
export interface ReachWords {
  /** Those a new condition may name. */
  variables: readonly ConditionVariable[];
  /** All of them, for reading a stored one and saying whom it reaches. */
  wordVariables: readonly ConditionVariable[];
  names: ConditionNames;
}

type Choice =
  | 'asRead'
  | 'none'
  | 'all'
  | 'own'
  | 'units'
  | 'unitsBelow'
  | 'colleagues'
  | 'linked'
  | 'portalRecord'
  | 'condition';

/** A choice that is made on screen and not yet stored. */
type Making =
  | { kind: 'condition'; chosen: boolean; open: boolean }
  | { kind: 'units'; below: boolean }
  | { kind: 'linked' }
  | null;

export const checkRoleCondition = (raw: unknown): void => {
  // For its refusal only: its answer holds stand-in ids.
  parseRoleCondition(raw);
};

/**
 * A condition may have a hundred lines, and every change of the role renders the role several
 * times: the editor is drawn again only when something of its own changed.
 */
export const ConditionOfRule = memo(ConditionEditor);

/** What the store calls the choice of one action while it is not finished. */
export const causeOf = (roleId: string, typeId: string, action: string): string =>
  `role:${roleId}:${typeId}:${action}`;

/**
 * Holds publishing back as long as `open`. The store forgets a hold with a refused page save while
 * the lines are still on screen: it is set again. Leaving the role takes it away with the lines.
 */
export function useHold(cause: string, open: boolean): void {
  const { invalid, setInvalid } = useBuilder().store;
  const held = invalid.has(cause);
  useEffect(() => {
    if (held !== open) setInvalid(cause, open);
  }, [held, open, cause, setInvalid]);
  useEffect(() => () => setInvalid(cause, false), [cause, setInvalid]);
}

/** The fields a condition may name, by what they are: with others its editor starts anew. */
export const shapeOf = (type: ReachType): string =>
  JSON.stringify(type.conditionFields.map((f) => [f.id, f.type, f.options?.map((o) => o.id)]));

/** Whether a rule holds what `access.rules` governs. */
export const usesAccessRules = (rule: unknown): boolean =>
  rule !== undefined &&
  !same(accessRuleUnits('role', { rules: { _: { read: rule } } }), { rules: [] });

type Stored = { allow?: unknown; when?: Expr; via?: unknown };

/** The entries of a stored `via`, whatever they hold. */
const links = (via: unknown): { field?: unknown; action?: unknown }[] =>
  Array.isArray(via) ? via.map((e) => (typeof e === 'object' && e !== null ? e : {})) : [];

export interface ReachPickerProps {
  /** One of the four actions, or `actions.<key>` for a named one. */
  action: string;
  actionName: string;
  /** What no rule at all means: `read` for the named action `export` (permissions.md §2.2). */
  absentMeans?: 'none' | 'read';
  typeName: string;
  roleId: string;
  type: ReachType;
  words: ReachWords;
  lookups: ConditionLookups;
  /** The role is a portal role: its holders have no unit, group or colleague. */
  portal: boolean;
  /** Whether the server takes what `access.rules` governs from this role. */
  rulesOn: boolean;
  rule: unknown;
  onRule(change: RuleChange): void;
}

/** The value as long as it stays deep equal: a saved draft builds every object anew. */
export function useKept<T>(value: T): T {
  const kept = useRef(value);
  if (!same(kept.current, value)) kept.current = value;
  return kept.current;
}

export function ReachPicker({
  action,
  actionName,
  absentMeans = 'none',
  typeName,
  roleId,
  type,
  words,
  lookups,
  portal,
  rulesOn,
  rule: given,
  onRule,
}: ReachPickerProps) {
  const { t, i18n } = useTranslation('builder');
  const lang = i18n.language;
  const fields = type.conditionFields;
  // The draft may give the same rule with its members in another order: that is no other rule, and
  // the condition editor, which goes by the text of its value, must not start over for it.
  const rule = useKept(given);
  const stored = (rule ?? {}) as Stored;
  const reach = useMemo(() => reachOf(rule, fields, absentMeans), [rule, fields, absentMeans]);
  const locked = useMemo(() => !rulesOn && usesAccessRules(rule), [rulesOn, rule]);
  // What the choices can show of the stored rule; `kept`: none of them stands for it.
  const mode: Choice | 'kept' = useMemo(() => {
    switch (reach.kind) {
      case 'asRead':
      case 'none':
      case 'all':
      case 'own':
      case 'linked':
        return reach.kind;
      case 'units':
        if (portal) return 'kept';
        return reach.below ? 'unitsBelow' : 'units';
      case 'colleagues':
        return portal ? 'kept' : 'colleagues';
      case 'condition':
        if (portal && same(reach.when, PORTAL_RECORD)) return 'portalRecord';
        return toLines(reach.when, fields, words.variables, lang) ? 'condition' : 'kept';
      default:
        return 'kept';
    }
  }, [reach, portal, fields, words.variables, lang]);

  const [making, setMaking] = useState<Making>(null);
  const [replacing, setReplacing] = useState(false);
  /** Counts the times the condition editor starts anew from what is stored. */
  const [round, setRound] = useState(0);
  const open = making === null ? false : making.kind !== 'condition' || making.open;

  // Another rule than the one this control made (a refusal, a newer draft), or other fields: what
  // is stored shows again, so nothing is half made any more. The condition editor is made anew,
  // since its own value may be the one it had: only the links beside it changed.
  const shape = shapeOf(type);
  const known = useRef({ rule, shape });
  useEffect(() => {
    const before = known.current;
    known.current = { rule, shape };
    if (before.shape === shape && same(before.rule, rule)) return;
    setMaking(null);
    setReplacing(false);
    setRound((n) => n + 1);
  }, [rule, shape]);

  useHold(causeOf(roleId, type.id, action), open);

  // "Replace this rule" and "Keep the rule" take their button away: the focus goes to the choices,
  // and back to the first button of the kept rule.
  const box = useRef<HTMLFieldSetElement>(null);
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current === null) return;
    const next = box.current?.querySelector<HTMLElement>(focusNext.current);
    focusNext.current = null;
    next?.focus();
  });

  const send = (next: unknown) => {
    if (same(next, rule)) return;
    known.current = { rule: next, shape };
    onRule(next === undefined ? { remove: true } : { set: next });
  };
  const sendReach = (next: Reach) => {
    const change = ruleOf(next, absentMeans);
    send('remove' in change ? undefined : change.set);
  };
  const stop = () => {
    setMaking(null);
    setReplacing(false);
  };
  const unitFieldId = reach.kind === 'units' ? reach.fieldId : undefined;
  const sendUnits = (fieldId: string, below: boolean) => {
    stop();
    sendReach({ kind: 'units', fieldId, below });
  };
  const choose = (next: Choice) => {
    // Back to what is stored, a stored condition with its lines too.
    if (next === mode && !replacing) {
      setMaking(null);
      return;
    }
    if (next === 'condition') {
      setMaking({ kind: 'condition', chosen: true, open: true });
      return;
    }
    if (next === 'units' || next === 'unitsBelow') {
      const below = next === 'unitsBelow';
      const only = type.unitFields.length === 1 ? type.unitFields[0]?.id : unitFieldId;
      if (only === undefined) setMaking({ kind: 'units', below });
      else sendUnits(only, below);
      return;
    }
    if (next === 'linked') {
      setMaking({ kind: 'linked' });
      return;
    }
    stop();
    if (next === 'portalRecord') sendReach({ kind: 'condition', when: PORTAL_RECORD });
    else sendReach({ kind: next });
  };

  const onCondition = (change: ConditionChange) => {
    if (change.status !== 'complete') {
      setMaking((m) => ({
        kind: 'condition',
        chosen: m?.kind === 'condition' && m.chosen,
        open: true,
      }));
      return;
    }
    setReplacing(false);
    setMaking({ kind: 'condition', chosen: false, open: false });
    send({ allow: true, when: change.value });
  };
  const latest = useRef(onCondition);
  latest.current = onCondition;
  const onChange = useCallback((change: ConditionChange) => latest.current(change), []);

  const label = t('roles.actionLabel', { action: actionName, type: typeName });
  const shown: Choice | '' =
    making?.kind === 'condition'
      ? 'condition'
      : making?.kind === 'units'
        ? making.below
          ? 'unitsBelow'
          : 'units'
        : making?.kind === 'linked'
          ? 'linked'
          : mode === 'kept'
            ? ''
            : mode;
  const keptView = locked || (mode === 'kept' && making === null && !replacing);
  const unitChoice = shown === 'units' || shown === 'unitsBelow';
  const unitField =
    making?.kind === 'units' ? undefined : type.unitFields.find((f) => f.id === unitFieldId);
  // Choosing links starts with none ticked, also after the last one of a stored rule was unticked.
  const linkIds = making?.kind !== 'linked' && reach.kind === 'linked' ? reach.fieldIds : [];
  const gone = linkIds.filter((id) => !type.linkFields.some((f) => f.id === id));
  const portalNot =
    portal && stored.allow !== false && stored.when !== undefined
      ? reachAllBy(treeOf(stored.when), words.wordVariables).portal
      : false;

  const linkedRule = LINKED_RULES.has(action) ? action : 'named';
  const options: { value: Choice; disabled?: boolean }[] = [
    ...(absentMeans === 'read' ? [{ value: 'asRead' as const }] : []),
    { value: 'none' },
    { value: 'all' },
    { value: 'own' },
    ...(rulesOn && !portal
      ? [
          { value: 'units' as const, disabled: type.unitFields.length === 0 },
          { value: 'unitsBelow' as const, disabled: type.unitFields.length === 0 },
          { value: 'colleagues' as const },
        ]
      : []),
    ...(rulesOn && (type.linkFields.length > 0 || shown === 'linked')
      ? [{ value: 'linked' as const }]
      : []),
    ...(portal && rulesOn ? [{ value: 'portalRecord' as const }] : []),
    { value: 'condition' },
  ];
  const optionText: Record<Choice, string> = {
    asRead: t('roles.mode.asRead'),
    none: t('roles.mode.none'),
    all: t('roles.mode.all'),
    own: t('roles.mode.own'),
    units: t('roles.reach.units'),
    unitsBelow: t('roles.reach.unitsBelow'),
    colleagues: t('roles.reach.colleagues'),
    linked: t('roles.reach.linked'),
    portalRecord: t('roles.reach.portalRecord'),
    condition: t('roles.mode.condition'),
  };

  const toggleLink = (id: string, on: boolean) => {
    const next = on ? [...linkIds, id] : linkIds.filter((x) => x !== id);
    if (next.length === 0) {
      setMaking({ kind: 'linked' });
      return;
    }
    stop();
    sendReach({ kind: 'linked', fieldIds: next });
  };

  const note = (content: string) => <p className="m-0 text-sm text-muted-foreground">{content}</p>;

  return (
    <fieldset
      ref={box}
      data-slot="role-action"
      data-action={action}
      className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0"
    >
      <legend className="mb-1.5 p-0 text-sm font-medium">
        {actionName}
        <span className="sr-only">: {typeName}</span>
      </legend>
      {keptView ? (
        <KeptRule
          rule={stored}
          type={type}
          words={words}
          locked={locked}
          onReplace={() => {
            focusNext.current = 'select';
            setReplacing(true);
          }}
        />
      ) : (
        <select
          className={`${selectClass} h-9`}
          aria-label={label}
          value={shown}
          onChange={(e) => choose(e.target.value as Choice)}
        >
          {shown === '' ? <option value="">{t('roles.reach.chooseNew')}</option> : null}
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {optionText[o.value]}
            </option>
          ))}
        </select>
      )}
      {replacing && !locked ? (
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              focusNext.current = '[data-slot="role-kept"] button';
              stop();
            }}
          >
            {t('roles.reach.keep')}
          </Button>
        </div>
      ) : null}
      {!keptView && unitChoice && (making !== null || type.unitFields.length > 1) ? (
        <select
          className={selectClass}
          aria-label={t('roles.reach.unitField', { action: actionName, type: typeName })}
          value={unitField?.id ?? ''}
          onChange={(e) => {
            if (e.target.value !== '') sendUnits(e.target.value, shown === 'unitsBelow');
          }}
        >
          {unitField ? null : <option value="">{t('roles.reach.chooseField')}</option>}
          {type.unitFields.map((f) => (
            <option key={f.id} value={f.id}>
              {text(f.name, lang) || t('condition.gone.field')}
            </option>
          ))}
        </select>
      ) : null}
      {!keptView && unitChoice && unitField ? (
        <>
          {note(t(unitField.creator ? 'roles.reach.creatorUnit' : 'roles.reach.needsUnit'))}
          {note(t('roles.reach.noUnit'))}
        </>
      ) : null}
      {!keptView && shown === 'linked' ? (
        <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
          <legend className="sr-only">
            {t('roles.reach.links', { action: actionName, type: typeName })}
          </legend>
          {[
            ...type.linkFields.map((f) => ({
              id: f.id,
              name: text(f.name, lang) || t('condition.gone.field'),
              target: text(f.target, lang),
            })),
            ...gone.map((id) => ({ id, name: t('condition.gone.field'), target: '' })),
          ].map((f) => {
            const on = linkIds.includes(f.id);
            return (
              <label key={f.id} className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!on && linkIds.length >= LINKS_MAX}
                  onChange={(e) => toggleLink(f.id, e.target.checked)}
                />
                <span>
                  {f.target
                    ? t('roles.reach.linkName', { field: f.name, target: f.target })
                    : f.name}
                </span>
              </label>
            );
          })}
          {linkIds.map((id) => {
            const f = type.linkFields.find((x) => x.id === id);
            return f ? (
              <p key={id} className="m-0 text-sm text-muted-foreground">
                {t(`roles.reach.linkedRule.${linkedRule}`, {
                  type: text(type.singular, lang),
                  field: text(f.name, lang),
                })}
              </p>
            ) : null;
          })}
          {linkIds.length >= LINKS_MAX ? note(t('roles.reach.linksMax', { max: LINKS_MAX })) : null}
        </fieldset>
      ) : null}
      {!keptView && shown === 'condition' ? (
        <ConditionOfRule
          key={round}
          label={t('roles.condition', { action: actionName, type: typeName })}
          value={making?.kind === 'condition' && making.chosen ? undefined : stored.when}
          onChange={onChange}
          fields={fields}
          variables={words.variables}
          lookups={lookups}
          names={words.names}
          check={checkRoleCondition}
        />
      ) : null}
      {/* No currency is guessed here: an amount without one is a line that is not finished. */}
      {!keptView && shown === 'condition' && fields.some((f) => f.type === 'money')
        ? note(t('forms.amountNeedsCurrency'))
        : null}
      {portalNot ? (
        <p data-slot="role-portal-not" className="m-0 text-sm">
          {t('roles.reach.portalNot')}
        </p>
      ) : null}
      {making !== null ? (
        <p role="status" data-slot="role-action-open" className="m-0 text-sm text-muted-foreground">
          {!open
            ? ''
            : making.kind === 'units'
              ? t('roles.reach.pickUnit')
              : making.kind === 'linked'
                ? t('roles.reach.pickLink')
                : t('roles.notStored')}
        </p>
      ) : null}
    </fieldset>
  );
}

/** A rule the choices do not stand for, in words. It stays as it is until it is replaced. */
function KeptRule({
  rule,
  type,
  words,
  locked,
  onReplace,
}: {
  rule: Stored;
  type: ReachType;
  words: ReachWords;
  locked: boolean;
  onReplace(): void;
}) {
  const { t, i18n } = useTranslation('builder');
  const lang = i18n.language;
  // What stands beside `allow: false` is ignored (permissions.md §1.3): its words would say more
  // than the rule gives.
  const nothing = rule.allow === false;
  const via = nothing ? [] : links(rule.via);
  const extra =
    !nothing &&
    (rule.allow !== true ||
      Object.keys(rule).some((m) => !['allow', 'when', 'via'].includes(m)) ||
      (rule.via !== undefined && via.length === 0));
  return (
    <div data-slot="role-kept" className="flex min-w-0 flex-col gap-2 text-sm">
      {nothing ? <p className="m-0">{t('roles.mode.none')}</p> : null}
      {!nothing && rule.when !== undefined ? (
        <WordsVariables.Provider value={words.wordVariables}>
          <ConditionWords node={treeOf(rule.when)} names={words.names} />
        </WordsVariables.Provider>
      ) : null}
      {via.length > 0 ? (
        <>
          {rule.when !== undefined ? <p className="m-0">{t('roles.reach.keptAnd')}</p> : null}
          {/* One link is enough (permissions.md §3.2). */}
          {via.length > 1 ? <p className="m-0">{t('condition.words.any')}</p> : null}
          <ul data-slot="role-kept-links" className="m-0 list-disc ps-6">
            {via.map((entry, i) => {
              const f = type.linkFields.find((x) => x.id === entry.field);
              const values = {
                field: f ? text(f.name, lang) : t('condition.gone.field'),
                target: f ? text(f.target, lang) : '',
              };
              const key =
                entry.action === undefined || entry.action === 'read'
                  ? 'keptLink'
                  : entry.action === 'update'
                    ? 'keptLinkUpdate'
                    : 'keptLinkOther';
              return (
                // A stored link has no identity but its place.
                <li key={i}>{t(`roles.reach.${key}`, values)}</li>
              );
            })}
          </ul>
        </>
      ) : null}
      {extra ? <p className="m-0">{t('roles.reach.keptOther')}</p> : null}
      <p className="m-0 text-muted-foreground">
        {t(locked ? 'roles.reach.locked' : 'roles.reach.kept')}
      </p>
      {locked ? null : (
        <div>
          <Button type="button" variant="outline" onClick={onReplace}>
            {t('roles.reach.replace')}
          </Button>
        </div>
      )}
    </div>
  );
}
