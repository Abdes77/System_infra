// The start of a restore (QU19.8): offered from a finished preview of the last 24 hours, asked with
// the customer's name, the moment, the typed subdomain and two boxes, neither ticked beforehand.
// The button waits for the subdomain only; everything else is the server's to refuse, each refusal
// at its field. Everything comes by props (QU19.20).
import type { RestoreRunDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input } from '@erp/ui';
import { useState } from 'react';
import { useFormat } from '../../../../routes/operations/format';
import { ChoiceRow, Field } from '../../../page-parts';
import { ConfirmCare } from '../../confirm';
import { Link } from '../link';
import { bothZones } from '../moment';
import { RestoreReport, type RestoreReportProps } from '../report-view';

/** How long the server starts a restore from a finished preview. */
const VALID_MS = 24 * 3_600_000;

export interface StartInput {
  confirmSubdomain: string;
  restoreRemovedAccess: boolean;
  confirmAccessChanges: boolean;
}

/** Why the server refused the start, as catalog keys for `t()`. */
export interface StartRefusal {
  /** About the preview or its moment. */
  preview?: string[] | undefined;
  subdomain?: string[] | undefined;
  access?: string[] | undefined;
  form?: string[] | undefined;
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
  const { run, tenantName, subdomain, zone, open, busy, refusal, onEdit } = props;
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const [typed, setTyped] = useState('');
  const [removed, setRemoved] = useState(false);
  const [review, setReview] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    // Emptied at the opening: the closing dialog is still on screen.
    if (open) {
      setTyped('');
      setRemoved(false);
      setReview(false);
    }
  }

  if (!props.mayRestore) {
    return (
      <p data-slot="start-who" className="m-0 text-sm text-muted-foreground">
        {t('restoreRun.start.who')}
      </p>
    );
  }
  const until = run.finishedAt === null ? Number.NaN : Date.parse(run.finishedAt) + VALID_MS;
  const valid = until > Date.now();
  const moment = bothZones(run.at, zone);
  return (
    <div data-slot="restore-start" className="flex min-w-0 flex-col items-start gap-2">
      <p className="m-0 text-sm">
        {valid
          ? t('restoreRun.start.intro', { time: when(new Date(until).toISOString()) })
          : t('restoreRun.start.expired')}
      </p>
      {valid ? (
        <Button type="button" variant="destructive" onClick={props.onOpen}>
          {t('restoreRun.start.open')}
        </Button>
      ) : null}
      <ConfirmCare
        open={open}
        onClose={props.onClose}
        title={t('restoreRun.start.title')}
        subject={t('restoreRun.start.text', { local: moment.local, zone, utc: moment.utc })}
        names={[tenantName]}
        confirm={t('restoreRun.start.confirm')}
        cancel={t('restoreRun.start.keep')}
        confirmDisabled={plain(typed) !== plain(subdomain)}
        destructive
        busy={busy}
        problem={refusal.form && !refusal.runHref ? t(refusal.form) : undefined}
        onConfirm={() =>
          props.onConfirm({
            confirmSubdomain: typed.trim(),
            restoreRemovedAccess: removed,
            confirmAccessChanges: review,
          })
        }
      >
        {refusal.preview ? (
          <p role="alert" data-slot="start-preview" className="m-0 text-sm text-destructive">
            {t(refusal.preview)}
          </p>
        ) : null}
        <Field
          id="restore-subdomain"
          label={t('restoreRun.start.subdomain', { subdomain })}
          required
          error={refusal.subdomain ? t(refusal.subdomain) : undefined}
        >
          {(control) => (
            <Input
              {...control}
              value={typed}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => {
                setTyped(event.target.value);
                onEdit();
              }}
            />
          )}
        </Field>
        <People run={run} members={props.members} removed={removed} />
        <div className="flex min-w-0 flex-col">
          <ChoiceRow
            control={
              <Checkbox
                checked={removed}
                aria-describedby="restore-removed-help"
                onCheckedChange={(on) => {
                  setRemoved(on === true);
                  onEdit();
                }}
              />
            }
          >
            {t('restoreRun.start.removed')}
          </ChoiceRow>
          <p id="restore-removed-help" className="m-0 text-[13px] text-muted-foreground">
            {t('restoreRun.start.removedHelp')}
          </p>
          <ChoiceRow
            control={
              <Checkbox
                checked={review}
                aria-invalid={refusal.access ? true : undefined}
                aria-describedby={refusal.access ? 'restore-review-error' : undefined}
                onCheckedChange={(on) => {
                  setReview(on === true);
                  onEdit();
                }}
              />
            }
          >
            {t('restoreRun.start.review')}
          </ChoiceRow>
          {refusal.access ? (
            <p id="restore-review-error" role="alert" className="m-0 text-[13px] text-destructive">
              {t(refusal.access)}
            </p>
          ) : null}
        </div>
        {refusal.form && refusal.runHref ? (
          <div role="alert" data-slot="start-open-run" className="text-sm text-destructive">
            <p className="m-0">{t(refusal.form)}</p>
            <Link href={refusal.runHref} onNavigate={props.onNavigate}>
              {t('restore.openRun')}
            </Link>
          </div>
        ) : null}
      </ConfirmCare>
    </div>
  );
}

/** Whose access the restore changes, from the preview's report, by what is ticked. */
function People({
  run,
  members,
  removed,
}: Pick<StartViewProps, 'run' | 'members'> & { removed: boolean }) {
  const { t } = useTranslation('admin');
  const found = (run.report as { access?: Record<string, unknown> } | null)?.access ?? {};
  const access = Object.fromEntries(
    Object.entries({
      membersRemoved: found.membersRemoved,
      rolesLowered: found.rolesLowered,
      tenantRolesChanged: found.tenantRolesChanged,
      // The preview was made without the box: with it they get back what they had. Of the people
      // who are gone only those do who still have an account and were not erased (an erased person
      // may still have one), and the preview does not say who.
      [removed ? 'membersMayReturn' : 'membersNotRestored']: found.membersNotRestored,
      [removed ? 'rolesRaised' : 'rolesKeptLive']: found.rolesKeptLive,
    }).filter(([, ids]) => Array.isArray(ids) && ids.length > 0),
  );
  return (
    <section
      aria-label={t('restoreRun.start.people')}
      data-slot="start-people"
      className="min-w-0 rounded-xl border p-3"
    >
      {Object.keys(access).length === 0 ? (
        <p className="m-0 text-sm">{t('restoreRun.start.nobody')}</p>
      ) : (
        <RestoreReport run={{ report: { access } }} members={members} typeNames={{}} />
      )}
    </section>
  );
}
