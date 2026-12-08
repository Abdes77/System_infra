// The schedule of the service credits: the bands (availability below X gives Y % of the fee), read
// by everyone who may see credits and edited by those who hold `credits.manage`. Up to ten bands.
import type { CreditBand } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { issueKey, scheduleQuery } from './queries';

const MAX_BANDS = 10;

type Draft = { belowPct: string; creditPct: string };

const toDraft = (bands: CreditBand[]): Draft[] =>
  bands.map((b) => ({ belowPct: String(b.belowPct), creditPct: String(b.creditPct) }));

/** The typed rows as bands; null when a cell is empty or not a number. */
function toBands(draft: Draft[]): CreditBand[] | null {
  const bands: CreditBand[] = [];
  for (const row of draft) {
    const belowPct = Number(row.belowPct.trim().replace(',', '.'));
    const creditPct = Number(row.creditPct.trim().replace(',', '.'));
    if (row.belowPct.trim() === '' || row.creditPct.trim() === '') return null;
    if (!Number.isFinite(belowPct) || !Number.isFinite(creditPct)) return null;
    bands.push({ belowPct, creditPct });
  }
  return bands;
}

export function ScheduleSection({ canManage }: { canManage: boolean }) {
  const { t } = useTranslation('admin');
  const schedule = useQuery(scheduleQuery());
  return (
    <section className="flex flex-col gap-3" data-slot="credit-schedule">
      <h2 className="m-0 text-lg font-semibold">{t('creditsPage.scheduleTitle')}</h2>
      <p className="m-0 text-sm text-muted-foreground">{t('creditsPage.scheduleHelp')}</p>
      {schedule.data ? (
        canManage ? (
          <Editor key={JSON.stringify(schedule.data.bands)} bands={schedule.data.bands} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('creditsPage.belowPct')}</TableHead>
                <TableHead>{t('creditsPage.creditPct')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {schedule.data.bands.map((band) => (
                <TableRow key={band.belowPct}>
                  <TableCell>{band.belowPct}</TableCell>
                  <TableCell>{band.creditPct}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )
      ) : null}
    </section>
  );
}

function Editor({ bands }: { bands: CreditBand[] }) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft[]>(() => toDraft(bands));
  const [local, setLocal] = useState(false);
  const save = useMutation({
    mutationFn: (next: CreditBand[]) => api.credits.setSchedule({ bands: next }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['credits'] });
    },
  });
  const change = (index: number, key: keyof Draft, value: string) => {
    setDraft((rows) => rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
    setLocal(false);
    save.reset();
  };
  return (
    <div className="flex flex-col gap-3" data-slot="credit-schedule-editor">
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {draft.map((row, index) => (
          <li key={index} className="flex flex-wrap items-center gap-2" data-band={index + 1}>
            <Input
              className="w-40"
              inputMode="decimal"
              aria-label={t('creditsPage.bandBelow', { n: index + 1 })}
              value={row.belowPct}
              onChange={(e) => change(index, 'belowPct', e.target.value)}
            />
            <Input
              className="w-40"
              inputMode="decimal"
              aria-label={t('creditsPage.bandCredit', { n: index + 1 })}
              value={row.creditPct}
              onChange={(e) => change(index, 'creditPct', e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              disabled={draft.length <= 1}
              onClick={() => {
                setDraft((rows) => rows.filter((_, i) => i !== index));
                setLocal(false);
                save.reset();
              }}
            >
              {t('creditsPage.removeBand', { n: index + 1 })}
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={draft.length >= MAX_BANDS}
          onClick={() => setDraft((rows) => [...rows, { belowPct: '', creditPct: '' }])}
        >
          {t('creditsPage.addBand')}
        </Button>
        <Button
          type="button"
          disabled={save.isPending}
          onClick={() => {
            const next = toBands(draft);
            if (!next) return setLocal(true);
            save.mutate(next);
          }}
        >
          {t('creditsPage.scheduleSave')}
        </Button>
        {save.isSuccess ? (
          <p role="status" className="m-0 text-sm">
            {t('creditsPage.scheduleSaved')}
          </p>
        ) : null}
        {local ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {t('creditsPage.issue.out_of_range')}
          </p>
        ) : null}
        {save.isError ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {t(issueKey(save.error))}
          </p>
        ) : null}
      </div>
    </div>
  );
}
