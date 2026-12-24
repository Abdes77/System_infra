// The drawer that sets one value of a preset. It keeps the value it was opened with: a read in
// between changes nothing under the typing. The procedure keeps no version, the last writer wins.
// When a save gets no answer, the preset is read again and tells whether it arrived (`outcomeOf`).
import { useTranslation } from '@erp/i18n';
import { Label } from '@erp/ui';
import { SettingField, type SettingProblem } from '@erp/ui/setting-field';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorCode, issuesOf, meQuery } from '../../api';
import { FormDrawer, issueKeys, issueText } from '../../views/page-parts';
import { currencyDigits, fieldOf, shownAs, useFieldTexts } from './field';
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
/** Answers that say the server did not store the value. */
const REFUSED = new Set(['FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'UNAUTHENTICATED']);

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
    const at = { module, key: setting.key };
    // As typed; the read that follows says when, who and what the server made of it.
    let written: SettingPresetRow = { preset, ...at, value: sent, updatedAt: '', updatedBy: null };
    try {
      await api.staff.settingPresets.set({ preset, ...at, value: sent });
    } catch (error) {
      const code = errorCode(error) ?? '';
      if (code === 'VALIDATION') return refuse(error);
      if (code === 'PAYLOAD_TOO_LARGE') {
        // Larger than the API reads at all; a value it can read is refused with `too_large`.
        setRefused([{ path: [], code: 'too_large' }]);
        return setProblem(['pageParts.issue.check']);
      }
      if (REFUSED.has(code)) {
        if (code === 'FORBIDDEN') {
          void client.invalidateQueries({ queryKey: meQuery().queryKey });
        }
        return setProblem(issueText(NS, error, []).problem);
      }
      // No answer that says anything: the value may have arrived all the same.
      const now = await readAgain(client, preset).catch(() => null);
      if (!now) return setProblem(issueKeys(NS, 'unchecked'));
      const stored = now.rows.find((r) => r.module === module && r.key === setting.key);
      const me = client.getQueryData(meQuery().queryKey)?.staffId;
      const outcome = outcomeOf(sent, row, stored, me);
      if (!stored || outcome !== 'saved') {
        return setProblem(issueKeys(NS, outcome === 'unchecked' ? 'unchecked' : 'unknown'));
      }
      written = stored;
    }
    await storeChange(client, preset, at, written);
    onSaved();
  };

  return (
    <FormDrawer
      open={open}
      title={t(canWrite ? 'presetsPage.setTitle' : 'presetsPage.viewTitle', { name })}
      onSubmit={() => {
        setRefused([]);
        if (shape.length > 0) return setProblem(['pageParts.issue.check']);
        setProblem(null);
        return save();
      }}
      onClose={onClose}
      dirty={shape.length > 0 || !sameValue(value, opened)}
      busy={false}
      problem={problem ? <p className="m-0">{t(problem)}</p> : undefined}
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
