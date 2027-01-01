// The version history (S062): the published versions of the workspace, newest first, with the
// date, the author, where each came from and its note, and a rollback with a confirmation. A
// rollback writes a new version that copies the chosen one; nothing is deleted.
import { text, useTranslation } from '@erp/i18n';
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
import { rolesOf } from '../roles-editor/model.ts';
import {
  otherRefusals,
  publishedRoles,
  type RefusedRole,
  refusedRoles,
} from '../roles-editor/refusals.ts';
import type { DraftIssue, VersionEntry } from '../source.ts';
import { describeError, isStaleBase, objectName, refusalIssues } from '../store.ts';
import { PublishRefusal } from '../workflow-editor/PublishRefusal.tsx';
import { partRefusal } from '../workflow-editor/right-words.ts';

const NOTE_MAX = 500;

/** What a rollback was refused for: workflows on their cards, roles in a list, the rest a line. */
interface Refused {
  issues: readonly DraftIssue[];
  roles: readonly RefusedRole[];
  line: string | null;
}

export function VersionsSection() {
  const { t, i18n } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const { store, source, api } = useBuilder();
  // Rolling back needs `config.publish`; without it the history is only read.
  const mayRollBack = store.state ? canPublish(store.state.grants) : false;
  const [versions, setVersions] = useState<VersionEntry[] | null>(null);
  /** Why the list could not be read. */
  const [loadError, setLoadError] = useState<string | null>(null);
  /** The version asked about, and the newest one the list showed when it was asked about. */
  const [choice, setChoice] = useState<number | null>(null);
  const [seen, setSeen] = useState<number | undefined>(undefined);
  /** Whether a rollback was refused because of a newer version: no reading of the list clears it. */
  const [changed, setChanged] = useState(false);
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  // What the last rollback was refused for; null: the cards are those of a refused publish.
  const [refused, setRefused] = useState<Refused | null>(null);
  const supported = source.versions !== undefined && source.rollback !== undefined;
  const baseVersion = store.state?.baseVersion;
  const rev = store.state?.rev;

  const load = useCallback(async () => {
    if (!source.versions) return;
    try {
      setVersions(await source.versions());
      setLoadError(null);
    } catch (e) {
      setLoadError(describeError(e));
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

  const said = refused?.line ?? loadError;
  const newest = versions?.[0]?.version;
  const when = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date(iso));

  /**
   * Opens the question for a version, or closes it (null). What was typed goes with the form, and so
   * does what was said of the version before.
   */
  function choose(version: number | null) {
    setChoice(version);
    setSeen(newest);
    setChanged(false);
    setNote('');
    setRefused(null);
  }

  /**
   * Says why a rollback was refused: a workflow on its card, a role by its name in the published
   * version, which the rollback would replace, else in the draft, and the rest in one line.
   */
  async function sayRefused(e: unknown) {
    const lang = i18n.language;
    const issues = refusalIssues(e);
    if (issues.length === 0) return setRefused({ issues, roles: [], line: describeError(e) });
    const { others } = partRefusal(issues, store.objects);
    const names = new Map(
      rolesOf(store.objects).map((r) => [r.id, text(r.body.name, lang) || r.key]),
    );
    if (others.length > 0) {
      for (const r of await publishedRoles(api)) names.set(r.id, text(r.name, lang) || r.key);
    }
    const say = (key: string, values?: Record<string, string>) => t(key, { ...values });
    const { roles, rest } = refusedRoles(
      others,
      say,
      (id) => names.get(id),
      (id) => objectName(store.objects, id, lang),
    );
    const { message } = e as { message?: unknown };
    const first = roles.length > 0 ? t('roles.refused.others') : String(message);
    const line = otherRefusals(first, rest, say, (id) => objectName(store.objects, id, lang));
    setRefused({ issues, roles, line });
  }

  async function rollback(toVersion: number) {
    if (!source.rollback || working || seen === undefined) return;
    setWorking(true);
    try {
      await store.flush();
      await source.rollback(toVersion, seen, note.trim() === '' ? undefined : note.trim());
      store.forgetRefusal();
      setDone(toVersion);
      choose(null);
      await store.reload();
      await load();
    } catch (e) {
      if (isStaleBase(e)) {
        // Somebody published since the question was opened: theirs stays, and the list is read again.
        choose(null);
        setChanged(true);
        await store.reload();
        await load();
        return;
      }
      await sayRefused(e);
    } finally {
      setWorking(false);
    }
  }

  return (
    <div data-slot="versions" className="flex flex-col gap-3">
      <h2 className="m-0 text-lg font-semibold">{t('versions.title')}</h2>
      <p className="m-0 text-sm text-muted-foreground">{t('versions.hint')}</p>
      <PublishRefusal refused={refused?.issues ?? store.refused} />
      {changed ? (
        <p role="alert" data-slot="versions-changed" className="text-sm text-destructive">
          {t('versions.changed')}
        </p>
      ) : null}
      {said ? (
        <p role="alert" data-slot="versions-error" className="text-sm text-destructive">
          {said}
        </p>
      ) : null}
      {refused && refused.roles.length > 0 ? (
        <div role="alert" data-slot="versions-refused" className="text-sm text-destructive">
          <p className="m-0 font-medium">
            {t('roles.refused.count', { count: refused.roles.length })}
          </p>
          <ul className="m-0 list-disc ps-5">
            {refused.roles.map((r) => (
              <li key={r.roleId}>
                {t('roles.refused.line', { name: r.name, sentence: r.sentence })}
              </li>
            ))}
          </ul>
        </div>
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
              // Not `disabled`: the focus stays on it while it works and after a refusal.
              aria-disabled={working}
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
