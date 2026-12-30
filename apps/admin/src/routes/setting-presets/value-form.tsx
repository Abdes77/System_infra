// The drawer that sets one value of a preset. It keeps the value it was opened with: a read in
// between changes nothing under the typing. The procedure keeps no version, the last writer wins.
// When a save gets no answer, the preset is read again and tells whether it arrived (`outcomeOf`).
// An untouched value is not sent. Where nothing is stored that is the built-in one: stored, it would
// no longer follow a later version. Who wants just that says so with the button beside the refusal.
import { useTranslation } from '@erp/i18n';
import { currencyDigits } from '@erp/money';
import { Button, Label } from '@erp/ui';
import { SettingField, type SettingProblem } from '@erp/ui/setting-field';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, errorCode, issuesOf, meQuery } from '../../api';
import { sameSession } from '../../staff-session';
import { FormDrawer, issueKeys, issueText, REFUSALS } from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { fieldOf, shownAs, useFieldTexts } from './field';
import {
  type Declaration,
  outcomeOf,
  readAgain,
  type SettingPresetRow,
  sameValue,
  storeChange,
} from './queries';

export type Target = {
  preset: string;
  module: string;
  setting: Declaration;
  row: SettingPresetRow | undefined;
};

const NS = 'presetsPage';

export function ValueForm({
  open,
  target,
  canWrite,
  reach,
  onClose,
  onSaved,
}: {
  open: boolean;
  target: Target;
  canWrite: boolean;
  /** Which workspaces a change reaches, in words; of a plan's preset also how many are on it. */
  reach: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const { texts, lang } = useFieldTexts();
  const { preset, module, setting, row } = target;
  const [opened] = useState<unknown>(() =>
    row ? shownAs(fieldOf(setting), row.value) : setting.default,
  );
  const [value, setValue] = useState<unknown>(opened);
  /** Why what is typed cannot be read; empty: it can. */
  const [shape, setShape] = useState<readonly SettingProblem[]>([]);
  const [refused, setRefused] = useState<readonly SettingProblem[]>([]);
  const [problem, setProblem] = useState<string[] | null>(null);
  /** The refusal is that of the built-in value, which may be stored on purpose. */
  const [builtIn, setBuiltIn] = useState(false);
  /** The next save is that of the built-in value on purpose. */
  const keep = useRef(false);
  /** What is stored is not what the drawer opened with, or not known: what looks untouched is sent. */
  const unsure = useRef(false);
  const sameStaff = useSameStaff(open);
  const id = 'preset-value';
  const name = t(setting.labelKey);

  const refuse = (error: unknown) => {
    const places: SettingProblem[] = [];
    let other: string | undefined;
    for (const { path, code } of issuesOf(error)) {
      const [head, ...rest] = path.split('.');
      if (head === 'value') places.push({ path: rest, code });
      else other ??= code;
    }
    setRefused(places);
    if (other) setProblem(issueKeys(NS, other));
    else if (places.length > 0) setProblem(['pageParts.issue.check']);
    else setProblem(issueKeys(NS, 'unknown'));
  };

  const save = async () => {
    const sent = value;
    const isMine = sameSession();
    const at = { module, key: setting.key };
    // As typed; the read that follows says when, who and what the server made of it.
    let written: SettingPresetRow = { preset, ...at, value: sent, updatedAt: '', updatedBy: null };
    try {
      await sameStaff();
      await api.staff.settingPresets.set({ preset, ...at, value: sent });
    } catch (error) {
      const code = errorCode(error) ?? '';
      if (code === 'VALIDATION') return refuse(error);
      if (code === 'PAYLOAD_TOO_LARGE') {
        // Larger than the API reads at all; a value it can read is refused with `too_large`.
        setRefused([{ path: [], code: 'too_large' }]);
        return setProblem(['pageParts.issue.check']);
      }
      if (REFUSALS.has(code)) {
        if (code === 'FORBIDDEN') {
          void client.invalidateQueries({ queryKey: meQuery().queryKey });
        }
        return setProblem(issueText(NS, error, []).problem);
      }
      // No answer that says anything: the value may have arrived all the same.
      const now = await readAgain(client, preset).catch(() => null);
      if (!now) {
        unsure.current = true;
        return setProblem(issueKeys(NS, 'unchecked'));
      }
      const stored = now.rows.find((r) => r.module === module && r.key === setting.key);
      const me = client.getQueryData(meQuery().queryKey)?.staffId;
      const outcome = outcomeOf(sent, row, stored, me);
      if (!stored || outcome !== 'saved') {
        unsure.current = outcome === 'unchecked';
        return setProblem(issueKeys(NS, outcome === 'unchecked' ? 'unchecked' : 'unknown'));
      }
      written = stored;
    }
    if (isMine()) await storeChange(client, preset, at, written);
    onSaved();
  };

  /** Why nothing is sent. "It already applies" is only said when nobody stored another value since. */
  const untouched = async () => {
    const now = await readAgain(client, preset).catch(() => null);
    const stored = now?.rows.find((r) => r.module === module && r.key === setting.key);
    if (now && !sameValue(stored?.value, row?.value)) {
      unsure.current = true;
      return setProblem(issueKeys(NS, 'stale'));
    }
    setBuiltIn(!row);
    setProblem(issueKeys(NS, row ? 'nothing' : 'built_in'));
  };

  const submit = () => {
    setRefused([]);
    setBuiltIn(false);
    if (shape.length > 0) return setProblem(['pageParts.issue.check']);
    setProblem(null);
    const same = sameValue(value, row ? row.value : setting.default);
    return same && !unsure.current && !keep.current ? untouched() : save();
  };

  return (
    <FormDrawer
      open={open}
      title={t(canWrite ? 'presetsPage.setTitle' : 'presetsPage.viewTitle', { name })}
      onSubmit={submit}
      onClose={onClose}
      dirty={shape.length > 0 || !sameValue(value, opened)}
      busy={false}
      problem={
        problem ? (
          <>
            <p className="m-0">{t(problem)}</p>
            {builtIn ? (
              // No submit button: as the first one of the form, Enter in the field would press it.
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-foreground"
                onClick={(event) => {
                  keep.current = true;
                  event.currentTarget.form?.requestSubmit();
                  // Only for this click, also when it was a second one that sends nothing.
                  keep.current = false;
                }}
              >
                {t('presetsPage.keepBuiltIn')}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
      readOnly={canWrite ? undefined : t('presetsPage.readOnly')}
    >
      {canWrite ? (
        <p data-slot="preset-reach" className="m-0 text-sm">
          {reach}
        </p>
      ) : null}
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label id={`${id}-label`} htmlFor={id} className="font-semibold">
          {name}
        </Label>
        {setting.helpKey === null ? null : (
          <p className="m-0 text-[13px] text-muted-foreground">{t(setting.helpKey)}</p>
        )}
        <SettingField
          id={id}
          field={fieldOf(setting)}
          value={value}
          disabled={!canWrite}
          problems={refused}
          texts={texts}
          lang={lang}
          currencyDigits={currencyDigits}
          onChange={(next) => {
            // The places of the server's problems move when entries do.
            setRefused([]);
            setProblem(null);
            setValue(next);
          }}
          onShapeChange={(next) => {
            setShape(next);
            setProblem(null);
            if (next.length > 0) setRefused([]);
          }}
        />
      </div>
    </FormDrawer>
  );
}
