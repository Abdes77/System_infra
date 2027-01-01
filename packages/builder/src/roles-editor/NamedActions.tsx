// The named actions of a record type (design part 12, 2.14; TUI02S08a): `export` always, where no
// rule at all means "as reading", and every other key a role of the draft has for the type, where
// no rule means "not allowed". Each is chosen like the four actions (`ReachPicker.tsx`). They open
// with a button that says how many have a rule: each may hold a condition of a hundred lines, which
// is drawn only when it is asked for.
import type { RoleBody } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useId, useState } from 'react';
import type { ConditionLookups } from '../condition/types.ts';
import { useBuilder } from '../context.tsx';
import type { RoleRules } from './model.ts';
import { ReachPicker, type ReachType, type ReachWords } from './ReachPicker.tsx';
import { closesPdf, ruleAt, withRule } from './reach.ts';
import { useSeen } from './TagRules.tsx';

const EXPORT = 'export';

/** The keys these roles have for the type besides `export`, sorted. */
export function namedKeys(bodies: readonly RoleBody[], typeId: string): string[] {
  const keys = new Set(
    bodies.flatMap((body) =>
      Object.hasOwn(body.rules, typeId) ? Object.keys(body.rules[typeId]?.actions ?? {}) : [],
    ),
  );
  keys.delete(EXPORT);
  return [...keys].sort();
}

export interface NamedActionsProps {
  roleId: string;
  type: ReachType;
  typeName: string;
  words: ReachWords;
  lookups: ConditionLookups;
  portal: boolean;
  rulesOn: boolean;
  rules: RoleRules;
  /** The keys besides `export` (`namedKeys`). */
  keys: readonly string[];
  onRules(rules: RoleRules): void;
}

export function NamedActions({ type, rules, keys, onRules, ...picker }: NamedActionsProps) {
  const { t, i18n } = useTranslation('builder');
  const shown = useSeen(keys);
  const [open, setOpen] = useState(false);
  /** Once open it stays drawn, so that closing it drops no condition that is half made. */
  const [drawn, setDrawn] = useState(false);
  const { invalid } = useBuilder().store;
  // What holds publishing back is never out of sight.
  const held = [...invalid].some((c) => c.startsWith(`role:${picker.roleId}:${type.id}:actions.`));
  const shows = open || held;
  const own = Object.hasOwn(rules, type.id) ? rules[type.id]?.actions : undefined;
  /** What the closed button does not let anyone overlook: exporting is not as reading. */
  const exporting = ruleAt(rules, type.id, `actions.${EXPORT}`) as { allow?: unknown } | undefined;
  const said = useId();
  return (
    <div data-slot="role-named-actions" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          aria-expanded={shows}
          aria-describedby={exporting ? said : undefined}
          disabled={held}
          onClick={() => {
            setOpen(!open);
            setDrawn(true);
          }}
        >
          {t('roles.named', { count: Object.keys(own ?? {}).length })}
        </Button>
        {exporting ? (
          <span id={said} data-slot="role-export-state" className="text-sm text-muted-foreground">
            {t(exporting.allow === false ? 'roles.exportOff' : 'roles.exportOwn')}
          </span>
        ) : null}
      </div>
      {drawn ? (
        <div hidden={!shows} className="flex flex-col gap-2">
          <p className="m-0 text-sm text-muted-foreground">{t('roles.namedHint')}</p>
          {closesPdf(ruleAt(rules, type.id, 'read'), exporting) ? (
            <p data-slot="role-export-no-pdf" role="status" className="m-0 text-sm">
              {t('roles.exportNoPdf')}
            </p>
          ) : null}
          <div className="grid gap-3 md:grid-cols-2">
            {[EXPORT, ...shown].map((key) => {
              const action = `actions.${key}`;
              const label = `roles.action.${key}`;
              return (
                <ReachPicker
                  key={key}
                  {...picker}
                  action={action}
                  actionName={i18n.exists(label, { ns: 'builder' }) ? t(label) : key}
                  absentMeans={key === EXPORT ? 'read' : 'none'}
                  type={type}
                  rule={ruleAt(rules, type.id, action)}
                  onRule={(change) => onRules(withRule(rules, type.id, action, change))}
                />
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
