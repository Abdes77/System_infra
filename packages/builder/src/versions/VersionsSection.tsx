// The version history (S062): the published versions of the workspace, newest first, with the
// date, the author, where each came from and its note, and a rollback with a confirmation. A
// rollback writes a new version that copies the chosen one; nothing is deleted.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '@erp/ui';
import { useCallback, useEffect, useState } from 'react';
import { canPublish } from '../access.ts';
import { useBuilder } from '../context.tsx';
import type { DraftIssue, VersionEntry } from '../source.ts';
import { describeError, objectName, publishIssueText } from '../store.ts';
import { workflowValidationIssues } from '../workflow-editor/issues.ts';
import { PublishRefusal } from '../workflow-editor/PublishRefusal.tsx';
import { onlyOthers } from '../workflow-editor/right-words.ts';

const NOTE_MAX = 500;

interface Refused {
  issues: readonly DraftIssue[];
  line: string | null;
}

export function VersionsSection() {
  const { t, i18n } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const { store, source } = useBuilder();
  // Rolling back needs `config.publish`; without it the history is only read.
  const mayRollBack = store.state ? canPublish(store.state.grants) : false;
  const [versions, setVersions] = useState<VersionEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  // What the last rollback was refused for, and the line for what no card says of it; null: the
  // cards are those of a refused publish.
  const [refused, setRefused] = useState<Refused | null>(null);
  const supported = source.versions !== undefined && source.rollback !== undefined;
  const baseVersion = store.state?.baseVersion;
  const rev = store.state?.rev;

  const load = useCallback(async () => {
    if (!source.versions) return;
    try {
      setVersions(await source.versions());
      setError(null);
    } catch (e) {
      setError(describeError(e));
    }
  }, [source]);

  // The list follows the published version: a publish or a rollback changes the base.
  useEffect(() => {
    void load();
  }, [load, baseVersion]);

  // A later publish or change speaks for itself. One that succeeds leaves `store.refused` as it was,
  // and gives another version or another draft.
  useEffect(() => setRefused(null), [store.refused, baseVersion, rev]);

  if (!supported) {
    // The draft of a template can be published all the same, and the builder leaves the cards here.
    return (
      <div data-slot="versions" className="flex flex-col gap-3">
        <PublishRefusal refused={store.refused} />
        <p data-slot="versions-none" className="text-sm text-muted-foreground">
          {t('versions.unsupported')}
        </p>
      </div>
    );
  }

  const said = error ?? refused?.line;
  const newest = versions?.[0]?.version;
  const when = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date(iso));

  /** Opens the question for a version, or closes it (null). What was typed goes with the form. */
  function choose(version: number | null) {
    setChoice(version);
    setNote('');
  }

  async function rollback(toVersion: number) {
    if (!source.rollback) return;
    setWorking(true);
    try {
      await store.flush();
      await source.rollback(toVersion, note.trim() === '' ? undefined : note.trim());
      setError(null);
      setRefused(null);
      store.forgetRefusal();
      setDone(toVersion);
      choose(null);
      await store.reload();
      await load();
    } catch (e) {
      const left = onlyOthers(e, store.objects);
      setError(null);
      setRefused({
        issues: workflowValidationIssues(e),
        line:
          left === null
            ? null
            : describeError(left, (issue) =>
                publishIssueText(
                  (key, values) => t(key, { ...values }),
                  issue,
                  (id) => objectName(store.objects, id, i18n.language),
                ),
              ),
      });
    } finally {
      setWorking(false);
    }
  }

  return (
    <div data-slot="versions" className="flex flex-col gap-3">
      <h2 className="m-0 text-lg font-semibold">{t('versions.title')}</h2>
      <p className="m-0 text-sm text-muted-foreground">{t('versions.hint')}</p>
      <PublishRefusal refused={refused?.issues ?? store.refused} />
      {said ? (
        <p role="alert" data-slot="versions-error" className="text-sm text-destructive">
          {said}
        </p>
      ) : null}
      {done !== null ? (
        <p role="status" data-slot="versions-done" className="text-sm">
          {t('versions.rolledBack', { version: done })}
        </p>
      ) : null}
      {versions === null ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('versions.version')}</TableHead>
              <TableHead>{t('versions.date')}</TableHead>
              <TableHead>{t('versions.author')}</TableHead>
              <TableHead>{t('versions.source')}</TableHead>
              <TableHead>{t('versions.note')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('versions.actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {versions.map((v) => (
              <TableRow key={v.version} data-slot="version-row" data-version={v.version}>
                <TableCell>
                  {v.version}
                  {v.version === newest ? (
                    <span className="ms-2 text-xs text-muted-foreground">
                      {t('versions.current')}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell>
                  <time dateTime={v.createdAt}>{when(v.createdAt)}</time>
                </TableCell>
                <TableCell>{v.author ?? (v.createdBy ? tr('user.unavailable') : '–')}</TableCell>
                <TableCell>{t(`versions.sources.${v.source}`)}</TableCell>
                <TableCell>{v.note ?? ''}</TableCell>
                <TableCell>
                  {v.version === newest || !mayRollBack ? null : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={t('versions.rollbackTo', { version: v.version })}
                      aria-expanded={choice === v.version}
                      disabled={working}
                      onClick={() => {
                        choose(choice === v.version ? null : v.version);
                        setDone(null);
                      }}
                    >
                      {t('versions.rollback')}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {choice !== null && mayRollBack ? (
        <fieldset
          aria-label={t('versions.confirmTitle', { version: choice })}
          data-slot="rollback-confirm"
          className="m-0 flex min-w-0 flex-col gap-2 rounded-md border p-3"
        >
          <p className="m-0 text-sm font-medium">
            {t('versions.confirmTitle', { version: choice })}
          </p>
          <p className="m-0 text-sm text-muted-foreground">
            {t('versions.confirmText', { version: choice })}
          </p>
          <Textarea
            aria-label={t('versions.noteLabel')}
            value={note}
            maxLength={NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={working}
              onClick={() => void rollback(choice)}
            >
              {t('versions.confirm', { version: choice })}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={working}
              onClick={() => choose(null)}
            >
              {t('versions.cancel')}
            </Button>
          </div>
        </fieldset>
      ) : null}
    </div>
  );
}
