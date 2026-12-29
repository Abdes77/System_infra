// What the advertising platforms invoiced against the spending in our ledger (`funds.compare`):
// one pasted line per account and month. The server compares; here the lines are only read.
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '@erp/ui';
import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorCode, issuesOf } from '../../api';
import { formatMinor } from '../credits/queries';
import { usePercent } from './actions';
import { MAX_COMPARE_LINES, parseAmount, refusalKey } from './queries';

export type InvoiceLine = {
  tenantId: string;
  accountId: string;
  month: string;
  invoicedMinor: number;
  currency: string;
};
export type Pasted =
  | { lines: InvoiceLine[]; numbers: number[]; badLine?: never }
  | { badLine: number };

/**
 * `workspace id, account id, month, amount, currency`, one line each, split by tabs or semicolons
 * when the line has one (so that an amount may have a decimal comma), else by commas. `numbers` is
 * the line of the pasted text each one came from.
 */
export function readLines(text: string, lang: string): Pasted {
  const lines: InvoiceLine[] = [];
  const numbers: number[] = [];
  for (const [index, row] of text.split('\n').entries()) {
    if (row.trim() === '') continue;
    const parts = row.split(/[\t;]/.test(row) ? /[\t;]/ : ',').map((part) => part.trim());
    const [tenantId = '', accountId = '', month = '', amount = '', code = ''] = parts;
    const currency = code.toUpperCase();
    const invoicedMinor = /^[A-Z]{3}$/.test(currency)
      ? parseAmount(amount, currency, lang)
      : null;
    if (parts.length !== 5 || !tenantId || !accountId || !month || invoicedMinor === null) {
      return { badLine: index + 1 };
    }
    lines.push({ tenantId, accountId, month, invoicedMinor, currency });
    numbers.push(index + 1);
  }
  return { lines, numbers };
}

export function CompareSection() {
  const { t, i18n } = useTranslation('admin');
  const percent = usePercent();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const compare = useMutation({
    mutationFn: ({ lines }: { lines: InvoiceLine[]; numbers: number[] }) =>
      api.advertisingFunds.funds.compare({ lines }),
    networkMode: 'always',
  });

  const submit = () => {
    compare.reset();
    const pasted = readLines(text, i18n.language);
    if (pasted.badLine !== undefined) {
      return setProblem(t('moneyPage.compare.badLine', { line: pasted.badLine }));
    }
    if (pasted.lines.length === 0) return setProblem(t('moneyPage.compare.noLines'));
    if (pasted.lines.length > MAX_COMPARE_LINES) {
      return setProblem(t('moneyPage.compare.tooMany', { max: MAX_COMPARE_LINES }));
    }
    setProblem(null);
    compare.mutate(pasted);
  };

  /** A refusal of one line names the line of the pasted text. */
  const refused = () => {
    const issue = errorCode(compare.error) === 'VALIDATION' ? issuesOf(compare.error)[0] : null;
    const at = /^lines\.(\d+)\./.exec(issue?.path ?? '');
    const line = at ? compare.variables?.numbers[Number(at[1])] : undefined;
    return line === undefined
      ? t(refusalKey(compare.error))
      : t('moneyPage.compare.badLine', { line });
  };
  const alert = problem ?? (compare.isError ? refused() : null);
  const sent = compare.variables?.lines ?? [];

  return (
    <section
      className="flex flex-col gap-3"
      data-slot="money-compare"
      aria-labelledby="money-compare"
    >
      <h2 id="money-compare" className="m-0 text-lg font-semibold">
        {t('moneyPage.compare.title')}
      </h2>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Label htmlFor="money-lines">{t('moneyPage.compare.lines')}</Label>
        <span id="money-lines-help" className="text-sm text-muted-foreground">
          {t('moneyPage.compare.help')}
        </span>
        <Textarea
          id="money-lines"
          aria-describedby="money-lines-help"
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" className="w-fit" disabled={compare.isPending}>
          {t('moneyPage.compare.run')}
        </Button>
      </form>
      {alert ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {alert}
        </p>
      ) : null}
      {compare.isPending ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('common:loading')}
        </p>
      ) : null}
      {compare.data ? (
        <Table data-slot="money-differences">
          <TableHeader>
            <TableRow>
              <TableHead>{t('moneyPage.compare.workspace')}</TableHead>
              <TableHead>{t('moneyPage.compare.account')}</TableHead>
              <TableHead>{t('moneyPage.compare.month')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.compare.invoiced')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.compare.ledger')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.compare.difference')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.compare.share')}</TableHead>
              <TableHead>{t('moneyPage.compare.result')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {compare.data.lines.map((line, i) => {
              // The answer has the lines in the order sent, with their amounts in our ledger.
              const invoice = sent[i] as InvoiceLine;
              const money = (minor: number) => formatMinor(minor, invoice.currency, i18n.language);
              return (
                <TableRow key={i} data-ok={line.ok}>
                  <TableCell className="whitespace-normal break-all">
                    <Link
                      to="/money/$tenantId"
                      params={{ tenantId: line.tenantId }}
                      className="underline underline-offset-4"
                    >
                      {line.tenantId}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-normal break-all">{line.accountId}</TableCell>
                  <TableCell>{line.month}</TableCell>
                  <TableCell className="text-end">{money(invoice.invoicedMinor)}</TableCell>
                  <TableCell className="text-end">{money(line.ledgerMinor)}</TableCell>
                  <TableCell className="text-end">{money(line.diffMinor)}</TableCell>
                  <TableCell className="text-end">
                    {line.diffBp === null ? t('moneyPage.compare.noShare') : percent(line.diffBp)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={line.ok ? 'secondary' : 'destructive'}>
                      {t(line.ok ? 'moneyPage.compare.ok' : 'moneyPage.compare.off')}
                    </Badge>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : null}
    </section>
  );
}
