// The import of a file, in a dialog: choose the file and the mode, the check (a dry run) with its
// counts and row errors, then the import. Up to 200 rows are written by the request itself, more
// by a job (`csv.jobs`) whose progress the dialog shows; closing does not stop it. The server
// does all the work with the user's own permissions; this only shows what it answers.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Progress,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import {
  type ChangeEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { formatNumber } from '../../fields/format.ts';
import type { CsvImportJob, CsvImportJobs, CsvImportResult, CsvTransfer } from '../../hooks.ts';
import { TABLE_HEAD_CLASS } from '../../tableHead.ts';
import {
  IMPORT_DIRECT_MAX_ROWS,
  type ImportRowError,
  importReasons,
  isActive,
  type Message,
  mayHaveWritten,
  milestoneOf,
  type Refusal,
  refusalOf,
  UNANSWERED,
  wantsJob,
} from './import-model.ts';

type Mode = 'create' | 'upsert';

const SELECT_CLASS =
  'h-9 rounded-md border border-input bg-background px-3 text-sm aria-disabled:opacity-60';

const NO_SUBSCRIPTION = () => () => {};

/** The import of `typeId` that runs or ran on the server; null without one or without `jobs`. */
export function useImportJob(jobs: CsvImportJobs | undefined, typeId: string): CsvImportJob | null {
  const read = useCallback(() => jobs?.current(typeId) ?? null, [jobs, typeId]);
  return useSyncExternalStore(jobs?.subscribe ?? NO_SUBSCRIPTION, read);
}

export interface ImportDialogProps {
  csv: CsvTransfer;
  typeId: string;
  /** The button that opened the dialog: the focus goes back to it. */
  opener: RefObject<HTMLButtonElement | null>;
  onClose(): void;
}

export function ImportDialog({ csv, typeId, opener, onClose }: ImportDialogProps) {
  const { t } = useTranslation('records');
  const job = useImportJob(csv.jobs, typeId);
  /** While rows are being sent the dialog stays, so that a refusal is seen. */
  const sending = useRef(false);
  /** Raised by "Import another file": the file step starts empty. */
  const [round, setRound] = useState(0);

  const close = () => {
    if (sending.current) return;
    if (job && !isActive(job)) csv.jobs?.dismiss(typeId);
    onClose();
  };
  const another = () => {
    if (job) csv.jobs?.dismiss(typeId);
    setRound((n) => n + 1);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        data-slot="csv-import"
        className="max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto bg-card"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          opener.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('list.csv.import')}</DialogTitle>
          <DialogDescription>{t('list.csv.help')}</DialogDescription>
        </DialogHeader>
        {job && csv.jobs ? (
          <JobStep job={job} jobs={csv.jobs} onClose={close} onAnother={another} />
        ) : (
          <FileStep
            key={round}
            csv={csv}
            typeId={typeId}
            sending={sending}
            onClose={close}
            onAnother={another}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function useMessage(): (message: Message) => string {
  const { t } = useTranslation('records');
  return (message) => t(message.key, { ...message.values });
}

function Refused({ messages, children }: { messages: Message[]; children?: ReactNode }) {
  const say = useMessage();
  return (
    <Alert variant="destructive">
      <AlertDescription>
        {messages.map((m) => (
          <p key={`${m.key}-${m.values?.column ?? ''}`}>{say(m)}</p>
        ))}
        {children}
      </AlertDescription>
    </Alert>
  );
}

/**
 * Asks in place before something is done. The focus goes to the way back and, once the question is
 * gone, to `opener`, the button it stood in for.
 */
function Question({
  slot,
  text,
  keep,
  yes,
  variant,
  busy = false,
  opener,
  onKeep,
  onYes,
}: {
  slot: string;
  text: string;
  keep: string;
  yes: string;
  variant: 'default' | 'destructive';
  busy?: boolean;
  opener: RefObject<HTMLButtonElement | null>;
  onKeep(): void;
  onYes(): void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    back.current?.focus();
    return () => opener.current?.focus();
  }, [opener]);
  return (
    <fieldset data-slot={`${slot}-ask`} className="flex flex-col gap-2 text-sm">
      <legend className="mb-2">{text}</legend>
      <div className="flex flex-wrap justify-end gap-2">
        <Button ref={back} type="button" variant="outline" size="sm" onClick={onKeep}>
          {keep}
        </Button>
        <Button
          type="button"
          variant={variant}
          size="sm"
          data-slot={`${slot}-yes`}
          aria-disabled={busy}
          onClick={onYes}
        >
          {yes}
        </Button>
      </div>
    </fieldset>
  );
}

function FileStep({
  csv,
  typeId,
  sending,
  onClose,
  onAnother,
}: {
  csv: CsvTransfer;
  typeId: string;
  sending: RefObject<boolean>;
  onClose(): void;
  onAnother(): void;
}) {
  const { t } = useTranslation('records');
  const [mode, setMode] = useState<Mode>('create');
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [report, setReport] = useState<CsvImportResult | null>(null);
  const [busy, setBusy] = useState<'checking' | 'sending' | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [uncheckable, setUncheckable] = useState(false);
  /** The text of a file whose import ended without saying whether rows were written. */
  const [unsure, setUnsure] = useState<string | null>(null);
  /** Asks before that same file is sent again. */
  const [asking, setAsking] = useState(false);
  const importButton = useRef<HTMLButtonElement>(null);
  const modeHelp = useId();
  /** The number of the newest check: the answer of an older one is dropped. */
  const newest = useRef(0);
  /** The mode as chosen now: it may change while the file is still being read. */
  const chosenMode = useRef<Mode>('create');

  const reset = () => {
    setAsking(false);
    setReport(null);
    setRefusal(null);
    setUncheckable(false);
  };

  const check = async (text: string, how: Mode) => {
    const mine = ++newest.current;
    reset();
    setBusy('checking');
    try {
      const answer = await csv.importCsv({ typeId, mode: how, dryRun: true, csv: text });
      if (mine !== newest.current) return;
      setReport(answer);
    } catch (error) {
      if (mine !== newest.current) return;
      const refused = refusalOf(error, 'check');
      setRefusal(refused);
      setUncheckable(refused.uncheckable);
    }
    setBusy(null);
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    if (!chosen || sending.current) return;
    const mine = ++newest.current;
    setFile(null);
    reset();
    setBusy('checking');
    let text: string;
    try {
      text = await chosen.text();
    } catch {
      if (mine !== newest.current) return;
      setRefusal(refusalOf(null, 'run'));
      setBusy(null);
      return;
    }
    if (mine !== newest.current) return;
    setFile({ name: chosen.name, text });
    await check(text, chosenMode.current);
  };
  const onMode = async (next: Mode) => {
    if (sending.current) return;
    chosenMode.current = next;
    setMode(next);
    if (file) await check(file.text, next);
  };

  /** Writes the rows: by the request itself up to 200 of them, else as a job. */
  const run = async () => {
    if (!file || sending.current || busy) return;
    sending.current = true;
    setBusy('sending');
    setRefusal(null);
    const input = { typeId, mode, csv: file.text };
    const { jobs } = csv;
    // Without a check the size is unknown here: the job takes the file.
    let by: 'request' | 'job' =
      jobs && (!report || report.rows > IMPORT_DIRECT_MAX_ROWS) ? 'job' : 'request';
    try {
      if (jobs && by === 'job') {
        await jobs.start(input);
      } else {
        try {
          setReport(await csv.importCsv({ ...input, dryRun: false }));
          setUnsure(null);
        } catch (error) {
          if (!jobs || !wantsJob(error)) throw error;
          by = 'job';
          await jobs.start(input);
        }
      }
    } catch (error) {
      const unclear = mayHaveWritten(error, by);
      if (unclear) setUnsure(file.text);
      const refused = unclear ? UNANSWERED : refusalOf(error, 'run');
      setRefusal(refused);
      if (!refused.retry) setUncheckable(false);
    } finally {
      sending.current = false;
      setBusy(null);
    }
  };

  const confirmable = report?.dryRun === true && report.created + report.updated > 0;
  const frozen = busy === 'sending';
  /** "Import": asks first when the file may be in the list already. */
  const press = () => {
    if (frozen || busy) return;
    if (file && file.text === unsure) setAsking(true);
    else void run();
  };
  return (
    <>
      <div className="flex flex-col gap-4 text-sm">
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">{t('list.csv.file')}</span>
          <input
            type="file"
            accept=".csv,text/csv"
            data-slot="csv-file"
            className="w-full min-w-0 aria-disabled:opacity-60"
            aria-disabled={frozen}
            onClick={(e) => {
              if (frozen) e.preventDefault();
              // The same file, corrected, is a change only for an empty input.
              else e.currentTarget.value = '';
            }}
            onChange={(e) => void onFile(e)}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">{t('list.csv.mode')}</span>
          <select
            data-slot="csv-mode"
            className={SELECT_CLASS}
            aria-disabled={frozen}
            aria-describedby={mode === 'upsert' ? modeHelp : undefined}
            value={mode}
            onChange={(e) => void onMode(e.target.value as Mode)}
          >
            <option value="create">{t('list.csv.modeCreate')}</option>
            <option value="upsert">{t('list.csv.modeUpsert')}</option>
          </select>
        </label>
        {mode === 'upsert' ? (
          <p id={modeHelp} className="text-muted-foreground">
            {t('list.csv.modeUpsertHelp')}
          </p>
        ) : null}
        <p role="status" className="text-muted-foreground empty:hidden">
          {busy === 'checking'
            ? t('list.csv.checking')
            : busy === 'sending'
              ? t('list.csv.working')
              : ''}
        </p>
        {refusal ? (
          <Refused messages={refusal.messages}>
            {refusal.retry && !report && !uncheckable && file ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-slot="csv-retry"
                onClick={() => void check(file.text, mode)}
              >
                {t('common:tryAgain')}
              </Button>
            ) : null}
          </Refused>
        ) : null}
        {uncheckable && csv.jobs ? (
          <p className="text-muted-foreground">{t('list.csv.withoutCheckHelp')}</p>
        ) : null}
        {/* The check says "nothing is saved yet", which is not known any more after no answer. */}
        {report && file && refusal !== UNANSWERED ? (
          <Report report={report} fileName={file.name} />
        ) : null}
        {asking ? (
          <Question
            slot="csv-again"
            text={t('list.csv.againAsk')}
            keep={t('common:cancel')}
            yes={t('list.csv.again')}
            variant="default"
            opener={importButton}
            onKeep={() => setAsking(false)}
            onYes={() => {
              setAsking(false);
              void run();
            }}
          />
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" aria-disabled={frozen} onClick={onClose}>
          {t('list.csv.close')}
        </Button>
        {report && !report.dryRun ? (
          <Button type="button" variant="outline" data-slot="csv-another" onClick={onAnother}>
            {t('list.csv.another')}
          </Button>
        ) : null}
        {uncheckable && csv.jobs && !asking ? (
          <Button
            ref={importButton}
            type="button"
            data-slot="csv-unchecked"
            aria-disabled={frozen}
            onClick={press}
          >
            {t('list.csv.withoutCheck')}
          </Button>
        ) : null}
        {confirmable && !asking ? (
          <Button
            ref={importButton}
            type="button"
            data-slot="csv-confirm"
            aria-disabled={frozen}
            onClick={press}
          >
            {t('list.csv.confirm')}
          </Button>
        ) : null}
      </DialogFooter>
    </>
  );
}

/** A finished answer of the request: a check, or the import it did itself. */
function Report({ report, fileName }: { report: CsvImportResult; fileName: string }) {
  const { t, i18n } = useTranslation('records');
  const number = (n: number) => formatNumber(n, i18n.language);
  return (
    <div
      data-slot="csv-report"
      data-dry-run={report.dryRun}
      className="flex min-w-0 flex-col gap-2"
    >
      <p>
        {t(report.dryRun ? 'list.csv.dryRun' : 'list.csv.done', { name: fileName })}{' '}
        <span data-slot="csv-counts">
          {t(report.dryRun ? 'list.csv.counts' : 'list.csv.result', {
            rows: number(report.rows),
            created: number(report.created),
            updated: number(report.updated),
            failed: number(report.failed),
          })}
        </span>
      </p>
      {report.notices?.map((n) => (
        <p key={n.field} data-slot="csv-notice" className="text-muted-foreground">
          {t('list.csv.notice', { field: n.field })}
        </p>
      ))}
      <Errors errors={report.errors} />
    </div>
  );
}

function Errors({ errors }: { errors: ImportRowError[] }) {
  const { t, i18n } = useTranslation('records');
  if (errors.length === 0) return null;
  return (
    // A region of its own that takes the focus, so that wide errors scroll by keyboard.
    <section
      aria-label={t('list.csv.errorsLabel')}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs the focus.
      tabIndex={0}
      className="min-w-0 overflow-x-auto rounded-xl border bg-card outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>[data-slot=table-container]]:overflow-visible"
    >
      <Table data-slot="csv-errors" aria-label={t('list.csv.errorsLabel')}>
        <TableHeader>
          <TableRow>
            <TableHead className={TABLE_HEAD_CLASS}>{t('list.csv.row')}</TableHead>
            <TableHead className={TABLE_HEAD_CLASS}>{t('list.csv.field')}</TableHead>
            <TableHead className={TABLE_HEAD_CLASS}>{t('list.csv.problem')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {errors.map((e, at) => (
            <TableRow key={at} data-row={e.row}>
              <TableCell className="px-3">{formatNumber(e.row, i18n.language)}</TableCell>
              <TableCell className="px-3">{e.field ?? ''}</TableCell>
              <TableCell className="px-3 whitespace-normal">
                {t(`list.csv.issue.${e.message}`, { defaultValue: t('list.csv.issue.other') })}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

/** A job: its progress while it runs, and its result once it ended. */
function JobStep({
  job,
  jobs,
  onClose,
  onAnother,
}: {
  job: CsvImportJob;
  jobs: CsvImportJobs;
  onClose(): void;
  onAnother(): void;
}) {
  const { t, i18n } = useTranslation('records');
  const number = (n: number) => formatNumber(n, i18n.language);
  const active = isActive(job);
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelRefused, setCancelRefused] = useState<Message[] | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const ran = useRef(active);

  // The button that had the focus went with the end of the import.
  useEffect(() => {
    if (ran.current && !active && document.activeElement === document.body) done.current?.focus();
    ran.current = active;
  }, [active]);

  const cancelNow = async () => {
    if (cancelling) return;
    setCancelling(true);
    setCancelRefused(null);
    try {
      await jobs.cancel(job.typeId);
    } catch (error) {
      const refused = refusalOf(error, 'run');
      setCancelRefused([{ key: 'records:list.csv.cancelFailed' }, ...refused.messages]);
    }
    setCancelling(false);
    setAsking(false);
  };

  const { reasons, rows } = importReasons(job.status, job.errors);
  const milestone = milestoneOf(job);
  const ended =
    job.status === 'done'
      ? t('list.csv.done')
      : job.status === 'cancelled'
        ? t('list.csv.cancelled')
        : t('list.csv.jobFailed');
  return (
    <>
      <div data-slot="csv-job" data-status={job.status} className="flex min-w-0 flex-col gap-3">
        <p role="status" className="sr-only" data-slot="csv-announce">
          {active
            ? milestone > 0
              ? t('list.csv.announce', { percent: number(milestone) })
              : ''
            : ended}
        </p>
        {job.status === 'queued' ? <p className="text-sm">{t('list.csv.waiting')}</p> : null}
        {active ? null : <p className="text-sm">{ended}</p>}
        {reasons.length > 0 ? <Refused messages={reasons} /> : null}
        <Progress
          value={job.done}
          max={job.rows}
          label={t('list.csv.progressLabel')}
          text={t('list.csv.progress', { done: number(job.done), rows: number(job.rows) })}
        />
        {job.status === 'done' ? (
          <div data-slot="csv-report" data-dry-run="false" className="text-sm">
            <p data-slot="csv-counts">
              {t('list.csv.result', {
                rows: number(job.rows),
                created: number(job.created),
                updated: number(job.updated),
                failed: number(job.failed),
              })}
            </p>
          </div>
        ) : (
          <p data-slot="csv-failed" className="text-muted-foreground text-sm">
            {t('list.csv.progressFailed', { failed: number(job.failed) })}
          </p>
        )}
        {active && job.unreachable ? (
          <p data-slot="csv-unreachable" className="text-sm">
            {t('list.csv.unreachable')}
          </p>
        ) : null}
        {active ? (
          <p className="text-muted-foreground text-sm">{t('list.csv.closeHelp')}</p>
        ) : (
          <Errors errors={rows} />
        )}
        {active && asking ? (
          <Question
            slot="csv-cancel"
            text={t('list.csv.cancelAsk')}
            keep={t('list.csv.keep')}
            yes={t('list.csv.cancel')}
            variant="destructive"
            busy={cancelling}
            opener={cancel}
            onKeep={() => setAsking(false)}
            onYes={() => void cancelNow()}
          />
        ) : null}
        {active && cancelRefused ? <Refused messages={cancelRefused} /> : null}
      </div>
      <DialogFooter>
        <Button ref={done} type="button" variant="outline" onClick={onClose}>
          {t('list.csv.close')}
        </Button>
        {active && !asking ? (
          <Button
            ref={cancel}
            type="button"
            variant="outline"
            data-slot="csv-cancel"
            onClick={() => setAsking(true)}
          >
            {t('list.csv.cancel')}
          </Button>
        ) : null}
        {active ? null : (
          <Button type="button" data-slot="csv-another" onClick={onAnother}>
            {t('list.csv.another')}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
