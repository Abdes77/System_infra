// The settings of a module that keeps them itself: the same fields, saved together with the version
// the person began with. What was typed stays until it is saved or taken back, whatever is read
// again meanwhile; only what was typed is sent, so a form of some settings changes no others.
import { useTranslation } from '@erp/i18n';
import { Button, Card, CardContent } from '@erp/ui';
import { useRef, useState } from 'react';
import type { SettingInfo, SettingsAccess } from '../../modules.ts';
import { problemsAt, same } from './model.ts';
import { Field, Notes, SettingHead, ShownValue, TOUCH } from './parts.tsx';
import { refusalOf, useWriting } from './writing.ts';

interface Draft {
  /** The version the form had when the person began; of no meaning while nothing is typed. */
  version: number | null;
  typed: ReadonlyMap<string, unknown>;
}
const NOTHING: Draft = { version: null, typed: new Map() };
const NO_KEYS: ReadonlySet<string> = new Set();

const withKey = (keys: ReadonlySet<string>, key: string, there: boolean): ReadonlySet<string> => {
  const next = new Set(keys);
  if (there) next.add(key);
  else next.delete(key);
  return next;
};

export function WholeForm({
  idOf,
  title,
  access,
  settings,
  onSaved,
}: {
  idOf(key: string): string;
  /** What the buttons are for, said to a reader. */
  title: string;
  access: SettingsAccess;
  settings: readonly SettingInfo[];
  onSaved(): void;
}) {
  const { t } = useTranslation('shell');
  const { values, version, canEdit } = access;
  const [draft, setDraft] = useState(NOTHING);
  const [unreadable, setUnreadable] = useState(NO_KEYS);
  /** The settings worked on since the last refusal: what was wrong with them is no longer said. */
  const [touched, setTouched] = useState(NO_KEYS);
  // A new key drops what is typed, also when the value it goes back to is the same.
  const [fresh, setFresh] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  /** The setting the last press was about. */
  const about = useRef<string | undefined>(undefined);

  const { typed } = draft;
  const shown = (key: string) => (typed.has(key) ? typed.get(key) : values[key]);
  const differs = (key: string) => typed.has(key) && !same(typed.get(key), values[key]);
  const changed = settings.filter(({ key }) => differs(key)).map(({ key }) => key);

  const headingOf = (key: string | undefined) =>
    [...(root.current?.querySelectorAll<HTMLElement>('[data-setting]') ?? [])]
      .find((one) => one.dataset.setting === key)
      ?.querySelector('h3') ?? null;
  const { busy, note, setNote, press, write } = useWriting(() =>
    headingOf(wrong[0]?.key ?? about.current),
  );
  const refusal = refusalOf(note);
  const problemsOf = (key: string) => (refusal && !touched.has(key) ? problemsAt(access, key) : []);
  const wrong = settings.filter(({ key }) => problemsOf(key).length > 0);
  const conflict = note === 'conflict' && typed.size > 0 && version !== draft.version;

  const drop = () => {
    setDraft(NOTHING);
    setUnreadable(NO_KEYS);
  };
  const giveUp = () => {
    press();
    about.current = changed[0] ?? [...unreadable][0];
    drop();
    setFresh((n) => n + 1);
    setNote(null);
  };

  /** The person worked on `key`: what was said of it is over, a conflict or another place's problem is not. */
  const workedOn = (key: string, back: boolean) => {
    setTouched((keys) => withKey(keys, key, true));
    const open =
      note === 'conflict'
        ? !back || [...changed, ...unreadable].some((other) => other !== key)
        : wrong.some((other) => other.key !== key);
    if (!open) setNote(null);
  };

  const save = (expected: number | null) => {
    about.current = changed[0];
    setTouched(NO_KEYS);
    setDraft((d) => ({ ...d, version: expected }));
    void write(
      () =>
        access.saveAll?.(Object.fromEntries(changed.map((key) => [key, typed.get(key)])), {
          version: expected,
        }),
      (outcome) => {
        if (outcome.status === 'refused') return outcome.error;
        // Where somebody else stored the very same values there is nothing to choose.
        const { current = null } = outcome.status === 'conflict' ? outcome : {};
        const stored = (key: string) =>
          current !== null && Object.hasOwn(current, key) && same(typed.get(key), current[key]);
        if (current && !changed.every(stored)) return 'conflict';
        drop();
        onSaved();
        return 'saved';
      },
    );
  };

  const said = note === 'saved' ? 'saved' : wrong.length > 0 ? 'refused' : null;
  const refused =
    refusal && wrong.length === 0
      ? t(`moduleSettings.${refusal.code === 'TENANT_READ_ONLY' ? 'readOnly' : 'notSaved'}`)
      : note === 'conflict'
        ? t('modules:settings.conflict')
        : '';

  return (
    <Card className="gap-0 py-4">
      <CardContent ref={root} className="flex min-w-0 flex-col gap-6 px-4">
        {settings.map((setting) => {
          const { key, field } = setting;
          const id = idOf(key);
          return (
            <div key={key} data-setting={key} className="flex min-w-0 flex-col gap-3">
              <SettingHead id={id} setting={setting} />
              <Field
                key={fresh}
                id={id}
                field={field}
                value={shown(key)}
                disabled={!canEdit || setting.editable === false || busy}
                problems={problemsOf(key)}
                helped={setting.helpKey !== undefined}
                onChange={(next) => {
                  const back = same(next, values[key]);
                  workedOn(key, back);
                  setDraft((d) => {
                    const now = new Map(d.typed);
                    if (back) now.delete(key);
                    else now.set(key, next);
                    return { version: d.typed.size > 0 ? d.version : version, typed: now };
                  });
                }}
                onShapeChange={(ok) => {
                  setUnreadable((keys) => withKey(keys, key, !ok));
                  if (ok) return;
                  workedOn(key, false);
                  // Unreadable text is kept too: the value it stands on must not change under it.
                  setDraft((d) =>
                    d.typed.has(key)
                      ? d
                      : {
                          version: d.typed.size > 0 ? d.version : version,
                          typed: new Map(d.typed).set(key, values[key]),
                        },
                  );
                }}
              />
              {conflict && differs(key) ? (
                <div
                  data-slot="setting-conflict"
                  className="min-w-0 rounded-lg border border-border p-3"
                >
                  <ShownValue
                    id={`${id}-newest`}
                    label={t('moduleSettings.newest')}
                    field={field}
                    value={values[key]}
                  />
                </div>
              ) : null}
            </div>
          );
        })}
        {/* Each pair is its own: a second press on "Save" must never land on "Use mine". */}
        {conflict ? (
          <div key="choice" className="flex flex-wrap gap-2">
            <Button
              type="button"
              className={TOUCH}
              disabled={!canEdit || busy || changed.length === 0 || unreadable.size > 0}
              onClick={() => save(version)}
            >
              {t('moduleSettings.useMine')}
            </Button>
            <Button
              type="button"
              variant="outline"
              className={TOUCH}
              disabled={busy}
              onClick={giveUp}
            >
              {t('moduleSettings.useTheirs')}
            </Button>
          </div>
        ) : canEdit || access.readOnly ? (
          <div key="save" className="flex flex-wrap gap-2">
            <Button
              type="button"
              className={TOUCH}
              aria-label={t('moduleSettings.saveFor', { name: title })}
              disabled={!canEdit || busy || changed.length === 0 || unreadable.size > 0}
              onClick={() => save(draft.version)}
            >
              {t('moduleSettings.save')}
            </Button>
            <Button
              type="button"
              variant="outline"
              className={TOUCH}
              aria-label={t('modules:settings.undoFor', { name: title })}
              disabled={!canEdit || busy || (changed.length === 0 && unreadable.size === 0)}
              onClick={giveUp}
            >
              {t('modules:settings.undo')}
            </Button>
          </div>
        ) : null}
        <Notes said={said ? t(`moduleSettings.${said}`) : ''} refused={refused} />
      </CardContent>
    </Card>
  );
}
