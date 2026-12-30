// The start of a restore (QU19.8): offered from a finished preview of the last 24 hours, asked with
// the customer's name, the moment, what happens to what was deleted since, whose access changes and
// the typed subdomain; nothing is chosen or ticked beforehand. What was deleted is asked for here:
// without an answer nothing is sent. Everything else is the server's to refuse, each refusal at its
// field. Everything comes by props (QU19.20).
import type { RestoreRunDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input } from '@erp/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useFormat } from '../../../../routes/operations/format';
import { ChoiceRow, Field } from '../../../page-parts';
import { ConfirmCare } from '../../confirm';
import { AccessReport } from '../access-view';
import { DeletedCounts } from '../deleted-view';
import { Link } from '../link';
import { momentWords } from '../moment';
import {
  accessSaid,
  accessToReview,
  asksDeleted,
  asksFiles,
  type Deleted,
  deletedOf,
  giveBackOf,
  listOf,
  objectOf,
  type Part,
} from '../report-read';
import type { RestoreReportProps } from '../report-view';

/** How long the server starts a restore from a finished preview. */
const VALID_MS = 24 * 3_600_000;

export interface StartInput {
  confirmSubdomain: string;
  restoreRemovedAccess: boolean;
  confirmAccessChanges: boolean;
  /** Everything that was deleted since stays deleted; the files do not. */
  keepDeleted?: 'all';
  /** What was deleted comes back, or the files alone. */
  confirmDeleted?: true;
}

/** Why the server refused the start, in words. */
export interface StartRefusal {
  /** About the preview or its moment. */
  preview?: string | undefined;
  subdomain?: string | undefined;
  access?: string | undefined;
  /** About what happens to what was deleted. */
  deleted?: string | undefined;
  form?: string | undefined;
  /** The unfinished run that stands in the way. */
  runHref?: string | undefined;
}

export interface StartViewProps {
  /** A finished preview. */
  run: RestoreRunDetail;
  tenantName: string;
  subdomain: string;
  zone: string;
  members: RestoreReportProps['members'];
  typeNames: RestoreReportProps['typeNames'];
  mayRestore: boolean;
  open: boolean;
  busy: boolean;
  refusal: StartRefusal;
  onOpen: () => void;
  onClose: () => void;
  /** Something was changed: what was refused before is gone. */
  onEdit: () => void;
  onConfirm: (input: StartInput) => void;
  onNavigate: (href: string) => void;
}

/** As the server compares them. */
const plain = (subdomain: string) => subdomain.trim().toLowerCase();

export function StartView(props: StartViewProps) {
  const { run, zone } = props;
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  if (!props.mayRestore) {
    return (
      <p data-slot="start-who" className="m-0 text-sm text-muted-foreground">
        {t('restoreRun.start.who')}
      </p>
    );
  }
  const until = run.finishedAt === null ? Number.NaN : Date.parse(run.finishedAt) + VALID_MS;
  const deleted = deletedOf(run.report);
  const valid = until > Date.now();
  // The server refuses a preview from before it counted what was deleted, whatever is chosen.
  const offered = valid && deleted !== null;
  return (
    <div data-slot="restore-start" className="flex min-w-0 flex-col items-start gap-2">
      <p className="m-0 text-sm">
        {offered
          ? t('restoreRun.start.intro', { time: when(new Date(until).toISOString()) })
          : t(valid ? 'restoreRun.start.notCounted' : 'restoreRun.start.expired')}
      </p>
      {offered ? (
        <>
          <Button type="button" variant="destructive" onClick={props.onOpen}>
            {t('restoreRun.start.open')}
          </Button>
          <Question
            {...props}
            deleted={deleted}
            subject={t('restoreRun.start.text', { moment: momentWords(run.at, zone, t) })}
          />
        </>
      ) : null}
    </div>
  );
}

type Choice = 'stay' | 'back';

const NOTHING = { typed: '', choice: null, files: false, removed: false, review: false } as const;

interface Given {
  typed: string;
  choice: Choice | null;
  files: boolean;
  removed: boolean;
  review: boolean;
}

function Question(props: StartViewProps & { deleted: Deleted; subject: string }) {
  const { run, tenantName, subdomain, open, busy, refusal, deleted } = props;
  const { t } = useTranslation('admin');
  const [given, setGiven] = useState<Given>(NOTHING);
  /** How often it was sent with an answer missing. */
  const [tries, setTries] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    // Emptied at the opening: the closing dialog is still on screen.
    if (open) {
      setGiven(NOTHING);
      setTries(0);
    }
  }
  const give = (more: Partial<Given>) => {
    setGiven((now) => ({ ...now, ...more }));
    props.onEdit();
  };

  const asked = {
    choice: asksDeleted(deleted),
    files: asksFiles(deleted),
    review: accessToReview(run.report).length > 0,
  };
  const noChoice = asked.choice && given.choice === null;
  const noFiles = asked.files && !given.files;
  const missing = noChoice || noFiles;
  const said = {
    choice:
      tries > 0 && noChoice
        ? t('restoreRun.start.choose')
        : asked.choice
          ? refusal.deleted
          : undefined,
    files:
      tries > 0 && noFiles
        ? t('restoreRun.start.tickFiles')
        : asked.choice
          ? undefined
          : refusal.deleted,
  };

  // What is refused or missing can stand far above the button, on a phone out of sight.
  const box = useRef<HTMLDivElement>(null);
  const toRefused = () =>
    box.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')
      ?.focus();
  useEffect(() => {
    if (tries > 0) toRefused();
  }, [tries]);
  const refusedAt = refusal.deleted ?? refusal.access ?? refusal.subdomain;
  useEffect(() => {
    if (refusedAt !== undefined) toRefused();
  }, [refusedAt]);

  const problem =
    tries > 0 && missing
      ? t('restoreRun.start.missing')
      : refusal.runHref === undefined
        ? refusal.form
        : undefined;
  return (
    <ConfirmCare
      open={open}
      onClose={props.onClose}
      title={t('restoreRun.start.title')}
      subject={props.subject}
      names={[tenantName]}
      confirm={t('restoreRun.start.confirm')}
      cancel={t('restoreRun.start.keep')}
      confirmDisabled={plain(given.typed) !== plain(subdomain)}
      destructive
      busy={busy}
      problem={problem}
      onConfirm={() => {
        if (missing) {
          setTries((n) => n + 1);
          return;
        }
        const back = asked.choice && given.choice === 'back';
        props.onConfirm({
          confirmSubdomain: given.typed.trim(),
          restoreRemovedAccess: given.removed,
          confirmAccessChanges: asked.review && given.review,
          ...(asked.choice && given.choice === 'stay' ? { keepDeleted: 'all' } : {}),
          ...(back || (asked.files && given.files) ? { confirmDeleted: true } : {}),
        });
      }}
    >
      <div ref={box} className="flex min-w-0 flex-col gap-4">
        <DeletedPart
          deleted={deleted}
          typeNames={props.typeNames}
          asked={asked}
          given={given}
          said={said}
          onGive={give}
        />
        <Access
          run={run}
          members={props.members}
          typeNames={props.typeNames}
          removed={given.removed}
        />
        <div className="flex min-w-0 flex-col">
          <Tick
            id="restore-removed"
            checked={given.removed}
            help={t('restoreRun.start.removedHelp')}
            onTick={(removed) => give({ removed })}
          >
            {t('restoreRun.start.removed')}
          </Tick>
          {asked.review ? (
            <Tick
              id="restore-review"
              checked={given.review}
              error={refusal.access}
              onTick={(review) => give({ review })}
            >
              {t('restoreRun.start.review')}
            </Tick>
          ) : null}
        </div>
        <Field
          id="restore-subdomain"
          label={t('restoreRun.start.subdomain', { subdomain })}
          required
          error={refusal.subdomain}
        >
          {(control) => (
            <Input
              {...control}
              value={given.typed}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => give({ typed: event.target.value })}
            />
          )}
        </Field>
        {/* Next to the button: it is about the preview, which has no field here. */}
        {refusal.preview ? (
          <p role="alert" data-slot="start-preview" className="m-0 text-sm text-destructive">
            {refusal.preview}
          </p>
        ) : null}
        {refusal.form && refusal.runHref ? (
          <div role="alert" data-slot="start-open-run" className="text-sm text-destructive">
            <p className="m-0">{refusal.form}</p>
            <Link href={refusal.runHref} onNavigate={props.onNavigate}>
              {t('restore.openRun')}
            </Link>
          </div>
        ) : null}
      </div>
    </ConfirmCare>
  );
}

const HELP = 'm-0 text-[13px] text-muted-foreground';
const ERROR = 'm-0 text-[13px] text-destructive';

/** A box to tick with its help and its refusal. */
function Tick({
  id,
  checked,
  help,
  error,
  onTick,
  children,
}: {
  id: string;
  checked: boolean;
  help?: string | undefined;
  error?: string | undefined;
  onTick: (on: boolean) => void;
  children: ReactNode;
}) {
  const told = [help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
  return (
    <>
      <ChoiceRow
        control={
          <Checkbox
            checked={checked}
            aria-invalid={error ? true : undefined}
            aria-describedby={told || undefined}
            onCheckedChange={(on) => onTick(on === true)}
          />
        }
      >
        {children}
      </ChoiceRow>
      {help ? (
        <p id={`${id}-help`} className={HELP}>
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className={ERROR}>
          {error}
        </p>
      ) : null}
    </>
  );
}

/** What was deleted since, and what is to happen to it. */
function DeletedPart({
  deleted,
  typeNames,
  asked,
  given,
  said,
  onGive,
}: {
  deleted: Deleted;
  typeNames: RestoreReportProps['typeNames'];
  asked: { choice: boolean; files: boolean };
  given: Given;
  said: { choice: string | undefined; files: string | undefined };
  onGive: (more: Partial<Given>) => void;
}) {
  const { t } = useTranslation('admin');
  const files = deleted.files.total;
  return (
    <section
      aria-label={t('restore.report.deletedTitle')}
      data-slot="start-deleted"
      className="flex min-w-0 flex-col gap-2 rounded-xl border p-3 text-sm"
    >
      <h3 className="m-0 text-sm font-bold">{t('restore.report.deletedTitle')}</h3>
      <DeletedCounts deleted={deleted} typeNames={typeNames} />
      {asked.choice || asked.files ? <p className="m-0">{t('restore.report.deletedAsk')}</p> : null}
      {asked.choice ? (
        <fieldset
          aria-describedby={said.choice ? 'restore-deleted-error' : undefined}
          className="m-0 flex min-w-0 flex-col border-0 p-0"
        >
          <legend className="p-0 font-semibold">
            {t('restoreRun.start.deleted')}
            <span aria-hidden="true" className="text-destructive">
              {' *'}
            </span>
          </legend>
          {(['stay', 'back'] as const).map((choice) => (
            <div key={choice}>
              <ChoiceRow
                control={
                  <input
                    type="radio"
                    name="restore-deleted"
                    value={choice}
                    required
                    checked={given.choice === choice}
                    // A radio button has no `aria-invalid`.
                    data-invalid={said.choice ? true : undefined}
                    aria-describedby={`restore-deleted-${choice}${said.choice ? ' restore-deleted-error' : ''}`}
                    onChange={() => onGive({ choice })}
                  />
                }
              >
                {t(`restoreRun.start.${choice}`)}
              </ChoiceRow>
              <p id={`restore-deleted-${choice}`} className={HELP}>
                {t(`restoreRun.start.${choice}Help`)}
              </p>
            </div>
          ))}
          {said.choice ? (
            <p id="restore-deleted-error" role="alert" className={ERROR}>
              {said.choice}
            </p>
          ) : null}
        </fieldset>
      ) : null}
      {asked.choice ? <p className={HELP}>{t('restoreRun.start.some')}</p> : null}
      {asked.files ? (
        <div className="flex min-w-0 flex-col">
          <Tick
            id="restore-files"
            checked={given.files}
            help={t('restoreRun.start.filesHelp')}
            error={said.files}
            onTick={(on) => onGive({ files: on })}
          >
            {files === null
              ? t('restoreRun.start.filesUnknown')
              : t('restoreRun.start.files', { count: files })}
          </Tick>
        </div>
      ) : null}
    </section>
  );
}

/** Whose access the restore changes and what of it, from the preview's report, by what is ticked. */
function Access({
  run,
  members,
  typeNames,
  removed,
}: Pick<StartViewProps, 'run' | 'members' | 'typeNames'> & { removed: boolean }) {
  const { t } = useTranslation('admin');
  const report = objectOf(run.report) ?? {};
  const links = objectOf(report.links);
  const said = accessSaid(report);
  const lists = Object.entries(listsOf(objectOf(report.access) ?? {}, removed)).filter(
    ([, ids]) => Array.isArray(ids) && ids.length > 0,
  );
  const ends = typeof links?.revoked === 'number' && links.revoked > 0;
  return (
    <section
      aria-label={t('restoreRun.start.people')}
      data-slot="start-people"
      className="flex min-w-0 flex-col gap-2 rounded-xl border p-3 text-sm"
    >
      {said === 'nobody' ? <p className="m-0">{t('restoreRun.start.nobody')}</p> : null}
      {lists.length > 0 || ends ? (
        <AccessReport
          access={Object.fromEntries(lists)}
          links={ends ? links : null}
          members={members}
          typeNames={typeNames}
        />
      ) : null}
      {said === 'part' ? <p className="m-0">{t('restoreRun.start.accessUnknown')}</p> : null}
    </section>
  );
}

/** The lists of the preview as they are for this start. */
function listsOf(found: Part, removed: boolean): Part {
  const always = {
    membersRemoved: found.membersRemoved,
    rolesLowered: found.rolesLowered,
    invitationsRemoved: found.invitationsRemoved,
    tenantRolesChanged: found.tenantRolesChanged,
    roleDefinitionsChanged: found.roleDefinitionsChanged,
    orgUnitsChanged: found.orgUnitsChanged,
    configAccessChanged: found.configAccessChanged,
  };
  if (!removed) {
    return {
      ...always,
      membersNotRestored: found.membersNotRestored,
      rolesKeptLive: found.rolesKeptLive,
    };
  }
  // The preview was made without the box. What the box gives back stands in `giveBack`, and the
  // server gives back nothing else.
  const back = giveBackOf(found);
  if (back === null) {
    // From before that list: of the people who are gone only those get their access back who still
    // have an account and were not erased, and the preview does not say who.
    return {
      ...always,
      membersMayReturn: found.membersNotRestored,
      rolesRaised: found.rolesKeptLive,
    };
  }
  const members = new Set(back.flatMap((b) => (b.kind === 'member' ? [b.userId] : [])));
  const raised = new Set(back.flatMap((b) => (b.kind === 'raise' ? [b.userId] : [])));
  return {
    ...always,
    membersNotRestored: listOf(found.membersNotRestored)?.filter((id) => !members.has(id)),
    membersRestored: [...members],
    rolesKeptLive: listOf(found.rolesKeptLive)?.filter((id) => !raised.has(id)),
    rolesRaised: [...raised],
  };
}
