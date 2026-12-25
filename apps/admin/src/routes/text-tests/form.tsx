// The form "New test": the mail, its six texts as they are sent now beside a field for the new
// words, and the name of the test. "Save as draft" asks `experiments.texts.check` first; without
// faults the draft is made of the words in use and the checked wording, as they were answered.
import type {
  ExperimentTextFault,
  ExperimentTextGroup,
  ExperimentTextVersion,
} from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label, Textarea } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api, errorCode, issuesOf } from '../../api';
import { sameSession } from '../../staff-session';
import { textGroupsQuery } from './queries';
import { refusalText } from './refusal';

const SELECT = 'h-9 w-full max-w-sm rounded-md border bg-transparent px-3 text-sm';

/** The longest text the server takes (`experiments.texts.check`); it says so itself when over. */
const longest = (part: string): number => (part === 'subject' ? 120 : 600);

/** The longest name the server takes. */
const LONGEST_NAME = 200;

/** The words in use of a key: those of the version in use, else the built-in ones. */
const inUseWords = (group: ExperimentTextGroup, key: string, builtIn: string): string =>
  group.inUse.content.texts[key]?.en ?? builtIn;

/** The new words by key; a field left empty, or with the words in use, changes nothing. */
function changes(
  group: ExperimentTextGroup,
  typed: Readonly<Record<string, string>>,
): [string, string][] {
  return group.keys.flatMap(({ key, builtIn }): [string, string][] => {
    const words = (typed[key] ?? '').trim();
    return words === '' || words === inUseWords(group, key, builtIn) ? [] : [[key, words]];
  });
}

export function NewTest({
  onSaved,
  onCancel,
}: {
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useTranslation('admin');
  const groups = useQuery({ ...textGroupsQuery(), refetchOnMount: 'always' });
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  // Once answered, the words stay as they are while the form is open.
  const [held, setHeld] = useState<ExperimentTextGroup[] | null>(null);
  if (!held && groups.data && groups.isFetchedAfterMount) setHeld(groups.data.groups);

  return (
    <section
      className="flex flex-col gap-4 rounded-lg border bg-card p-4 text-card-foreground md:p-6"
      data-slot="new-text-test"
      aria-labelledby="new-text-test-title"
    >
      <h2
        id="new-text-test-title"
        ref={heading}
        tabIndex={-1}
        className="m-0 text-lg font-semibold"
      >
        {t('textTests.new')}
      </h2>
      {held ? (
        <Fields groups={held} onSaved={onSaved} onCancel={onCancel} />
      ) : (
        <>
          {groups.isError && !groups.isFetching ? (
            <p role="alert" className="m-0 text-sm text-destructive">
              {t('textTests.form.loadFailed')}
            </p>
          ) : (
            <p role="status" className="m-0 text-sm text-muted-foreground">
              {t('common:loading')}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {groups.isError ? (
              <Button onClick={() => void groups.refetch()}>{t('textTests.retry')}</Button>
            ) : null}
            <Button variant="outline" onClick={onCancel}>
              {t('common:cancel')}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function Fields({
  groups,
  onSaved,
  onCancel,
}: {
  groups: ExperimentTextGroup[];
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const [mail, setMail] = useState(groups[0]?.key ?? '');
  // What was typed, by key: a key belongs to one mail, so another mail keeps its own.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [ownName, setOwnName] = useState<string | null>(null);
  const [faults, setFaults] = useState<ExperimentTextFault[]>([]);
  const [nameWrong, setNameWrong] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** One more with every answer that found something: the first fault takes the focus. */
  const [refused, setRefused] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (refused === 0) return;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-fault]')?.focus();
  }, [refused]);

  const group = groups.find((g) => g.key === mail);
  if (!group) return null;
  const mailName = (key: string) => t(`textTests.groups.${key}`, { defaultValue: key });
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' });
  const name =
    ownName ??
    t('textTests.form.defaultName', { mail: mailName(mail), date: date.format(new Date()) });
  const changed = changes(group, typed);
  const faultText = ({ code, lang }: ExperimentTextFault): string => {
    const text = t(`textTests.faults.${code}`, {
      defaultValue: t('textTests.faults.other', { code }),
    });
    return lang && lang !== 'en' ? t('textTests.faults.inLanguage', { lang, text }) : text;
  };
  const textsOf = (found: ExperimentTextFault[]) => [...new Set(found.map(faultText))];
  const ownKeys = new Set(group.keys.map((k) => k.key));
  const general = textsOf(faults.filter((f) => f.key === null || !ownKeys.has(f.key)));

  const clear = () => {
    setFaults([]);
    setNameWrong(false);
    setFailed(null);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || changed.length === 0) return;
    clear();
    const length = [...name.trim()].length;
    if (length === 0 || length > LONGEST_NAME) {
      setNameWrong(true);
      setRefused((n) => n + 1);
      return;
    }
    setSaving(true);
    const isMine = sameSession();
    try {
      const texts = {
        ...group.inUse.content.texts,
        ...Object.fromEntries(changed.map(([key, words]) => [key, { en: words }])),
      };
      const answer = await api.experiments.texts.check({ group: group.key, texts });
      if (!isMine()) return;
      if (answer.faults.length > 0 || !answer.version) {
        if (answer.faults.length === 0) setFailed(t('textTests.refusal.failed'));
        setFaults(answer.faults);
        setRefused((n) => n + 1);
        return;
      }
      const versions: ExperimentTextVersion[] = [group.inUse, answer.version];
      await api.experiments.create({
        kind: 'text',
        subject: group.key,
        name: name.trim(),
        versions,
        shares: { a: 5000, b: 5000 },
        minDays: 14,
        maxDays: 90,
      });
      if (isMine()) await onSaved();
    } catch (error) {
      if (errorCode(error) === 'VALIDATION' && issuesOf(error)[0]?.path === 'name') {
        setNameWrong(true);
      } else {
        setFailed(refusalText(t, error));
      }
      setRefused((n) => n + 1);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form ref={form} onSubmit={(e) => void save(e)} className="flex flex-col gap-5" noValidate>
      <p className="m-0 text-sm text-muted-foreground">{t('textTests.form.intro')}</p>
      <div className="flex flex-col gap-2">
        <Label htmlFor="text-test-mail">{t('textTests.mail')}</Label>
        <select
          id="text-test-mail"
          className={SELECT}
          value={mail}
          disabled={saving}
          onChange={(e) => {
            setMail(e.target.value);
            clear();
          }}
        >
          {groups.map((g) => (
            <option key={g.key} value={g.key}>
              {mailName(g.key)}
            </option>
          ))}
        </select>
      </div>
      {general.length > 0 || failed ? (
        <div
          role="alert"
          data-fault=""
          tabIndex={-1}
          className="flex flex-col gap-1 rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {failed ? <p className="m-0">{failed}</p> : null}
          {general.map((text) => (
            <p key={text} className="m-0">
              {text}
            </p>
          ))}
        </div>
      ) : null}
      {group.keys.map(({ key, part, builtIn, marks }) => {
        const id = `text-${key}`;
        const words = typed[key] ?? '';
        const found = textsOf(faults.filter((f) => f.key === key));
        const label = t(`textTests.parts.${part}`, { defaultValue: part });
        const help = [
          `${id}-now`,
          ...(marks.length > 0 ? [`${id}-marks`] : []),
          `${id}-count`,
          ...(found.length > 0 ? [`${id}-faults`] : []),
        ].join(' ');
        return (
          <div
            key={key}
            data-key={key}
            className="grid gap-2 border-t pt-4 md:grid-cols-2 md:gap-4"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="m-0 text-sm font-semibold">{label}</h3>
              <span className="text-xs text-muted-foreground">{t('textTests.form.now')}</span>
              <p id={`${id}-now`} data-slot="words-now" className="m-0 text-sm break-words">
                {inUseWords(group, key, builtIn)}
              </p>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor={id}>{t('textTests.form.newWords', { part: label })}</Label>
              <Textarea
                id={id}
                rows={2}
                value={words}
                readOnly={saving}
                aria-invalid={found.length > 0 || undefined}
                aria-describedby={help}
                onChange={(e) => {
                  // A text of a mail is one line.
                  const next = e.target.value.replace(/[\r\n]+/g, ' ');
                  setTyped((now) => ({ ...now, [key]: next }));
                  setFaults((now) => now.filter((f) => f.key !== key && f.key !== null));
                  setFailed(null);
                }}
              />
              <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
                {marks.length > 0 ? (
                  <span id={`${id}-marks`}>
                    {t('textTests.form.keep', {
                      marks: marks.map((mark) => `{{${mark}}}`).join(', '),
                    })}
                  </span>
                ) : (
                  <span />
                )}
                <span id={`${id}-count`} data-slot="counter">
                  {t('textTests.form.counter', { n: [...words].length, max: longest(part) })}
                </span>
              </div>
              {found.length > 0 ? (
                <ul id={`${id}-faults`} className="m-0 list-none p-0 text-sm text-destructive">
                  {found.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
        );
      })}
      <div className="flex flex-col gap-2 border-t pt-4">
        <Label htmlFor="text-test-name">{t('textTests.form.name')}</Label>
        <Input
          id="text-test-name"
          className="max-w-sm"
          value={name}
          readOnly={saving}
          aria-invalid={nameWrong || undefined}
          aria-describedby={nameWrong ? 'text-test-name-fault' : undefined}
          onChange={(e) => {
            setOwnName(e.target.value);
            setNameWrong(false);
          }}
        />
        {nameWrong ? (
          <p id="text-test-name-fault" className="m-0 text-sm text-destructive">
            {t('textTests.form.nameWrong')}
          </p>
        ) : null}
      </div>
      <p id="text-test-save-help" className="m-0 text-sm text-muted-foreground">
        {t('textTests.form.saveHelp')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={changed.length === 0}
          aria-disabled={saving || undefined}
          aria-busy={saving}
          aria-describedby="text-test-save-help"
        >
          {t('textTests.form.save')}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('common:cancel')}
        </Button>
      </div>
    </form>
  );
}
