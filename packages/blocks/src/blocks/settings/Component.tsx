// The block `settings`: the settings of one module, drawn from what `useModuleSettings` answers.
// A module of the settings registry has a card per setting, one that keeps its settings itself has
// one form. This file draws the states; `SettingCard.tsx` and `WholeForm.tsx` hold what is typed.
import { text as pickText, useNamespacesOf, useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, Card, CardContent, Skeleton } from '@erp/ui';
import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { usePageScope } from '../../hooks.ts';
import { useModuleSettings } from '../../modules.ts';
import { type Asked, askedOf, shownSettings } from './model.ts';
import { AppLink, TOUCH } from './parts.tsx';
import { SettingCard } from './SettingCard.tsx';
import type { SettingsSettings } from './settings.ts';
import { WholeForm } from './WholeForm.tsx';

type Props = Pick<BlockProps<SettingsSettings>, 'id' | 'settings' | 'emit'>;

export default function SettingsBlock({ id, settings, emit }: Props) {
  const { scope } = usePageScope();
  // The page draws a new `now` with every change of a variable, which would be other settings each time.
  const [now] = useState(scope.now);
  const asked = askedOf(settings, { ...scope, now });
  if (!asked) return null;
  // What is typed belongs to one module and its params: others start anew.
  const key = JSON.stringify([asked.module, asked.params]);
  return <ModuleSettings key={key} id={id} settings={settings} emit={emit} asked={asked} />;
}

/** "Try again" goes while it loads, and everything when the module goes: where the focus is then. */
function useFocusKept(
  failed: boolean,
  ready: boolean,
  gone: boolean,
  title: RefObject<HTMLElement | null>,
) {
  const retried = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const lost = () =>
    !document.activeElement?.isConnected || document.activeElement === document.body;
  useEffect(() => {
    if (!retried.current) return;
    if (failed) {
      if (lost()) button.current?.focus();
    } else if (ready) {
      retried.current = false;
      if (lost()) title.current?.focus();
    }
  }, [failed, ready, title]);
  useEffect(() => {
    if (gone && lost()) title.current?.focus();
  }, [gone, title]);
  return {
    button,
    mark: () => {
      retried.current = true;
    },
  };
}

const ID_START = 'module-setting-';
const idPart = (key: string) => key.replaceAll('.', '-');

/** The blocks on screen whose ids begin with `ID_START` alone. */
const plain = new WeakSet<Element>();

/** What the ids of the fields begin with: more where a block that was there before has the same keys. */
function useIdStart(root: RefObject<HTMLElement | null>, keys: string): string {
  const own = useId();
  const [apart, setApart] = useState(false);
  useLayoutEffect(() => {
    const me = root.current;
    if (!me || keys === '') return;
    const taken = (key: string) =>
      [...document.querySelectorAll(`[id="${ID_START}${idPart(key)}-label"]`)].some((label) => {
        const block = label.closest('[data-slot="settings-block"]');
        return block !== null && block !== me && plain.has(block);
      });
    if (keys.split(' ').some(taken)) {
      plain.delete(me);
      setApart(true);
    } else plain.add(me);
  }, [keys, root]);
  return apart ? `${ID_START}${own}-` : ID_START;
}

function ModuleSettings({ id, settings, emit, asked }: Props & { asked: Asked }) {
  const { t, i18n } = useTranslation('shell');
  const { module } = asked;
  const access = useModuleSettings(module, asked.params);
  const { status, descriptions } = access;
  // The texts of a setting may be in a part of the catalog that no other block loads.
  const named = useNamespacesOf(descriptions);
  const ready = status === 'ready' && named;
  const failed = status === 'error' || (status === 'ready' && access.error !== undefined);
  const [wasReady, setWasReady] = useState(false);
  if (status === 'ready' && !wasReady) setWasReady(true);
  const gone = status === 'unavailable' && wasReady && access.page === undefined;

  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const retry = useFocusKept(failed, ready && !failed, gone, heading);
  const shown = ready ? shownSettings(descriptions, settings.keys) : [];
  const idStart = useIdStart(root, shown.map(({ key }) => key).join(' '));
  const idOf = (key: string) => `${idStart}${idPart(key)}`;

  // Unknown, or not for this person: nothing of it is said.
  if (status === 'unavailable' && access.page === undefined && !gone) return null;

  const title =
    pickText(settings.title ?? {}, i18n.language) ||
    t(`moduleSettings.modules.${module}.title`, { defaultValue: module });
  // Of a form that shows some of the settings, the others are not its business.
  const unknown = ready && !settings.keys?.length ? (access.unknownKeys ?? []) : [];

  return (
    <section
      ref={root}
      data-slot="settings-block"
      data-block-id={id}
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-4"
    >
      <h2 ref={heading} id={titleId} tabIndex={-1} className="m-0 text-xl font-semibold">
        {title}
      </h2>
      {gone ? (
        <p role="alert" data-slot="settings-gone" className="m-0 text-sm">
          {t('moduleSettings.gone')}
        </p>
      ) : null}
      {status === 'unavailable' && access.page !== undefined ? (
        <p data-slot="settings-own-page" className="m-0 flex flex-col items-start text-sm">
          <span>{t('modules:settings.ownPage')}</span>
          <AppLink href={access.page}>{t('modules:settings.openPage')}</AppLink>
        </p>
      ) : null}
      {failed ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-2">
            {t('moduleSettings.loadFailed')}
            <Button
              ref={retry.button}
              type="button"
              variant="outline"
              className={TOUCH}
              onClick={() => {
                retry.mark();
                access.refetch();
              }}
            >
              {t('moduleSettings.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {status === 'loading' || (status === 'ready' && !named) ? (
        <Loading count={settings.keys?.length || descriptions.length || 3} />
      ) : null}
      {ready && !access.canEdit && !access.readOnly ? (
        <p data-slot="settings-ask-admin" className="m-0 text-sm text-muted-foreground">
          {t('modules:settings.askAdmin')}
        </p>
      ) : null}
      {unknown.map((key) => (
        <p key={key} className="m-0 text-sm">
          {t('moduleSettings.unknownStored', { key })}
        </p>
      ))}
      {ready && shown.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('moduleSettings.noSettings')}</p>
      ) : null}
      {shown.length === 0 ? null : access.keeps === 'module' ? (
        <WholeForm
          idOf={idOf}
          title={title}
          access={access}
          settings={shown}
          onSaved={() => emit('saved', { module })}
        />
      ) : (
        shown.map((setting) => (
          <SettingCard
            key={setting.key}
            id={idOf(setting.key)}
            access={access}
            setting={setting}
            sources={settings.sources}
            onSaved={(key) => emit('saved', { module, key })}
          />
        ))
      )}
    </section>
  );
}

/** A skeleton per setting, as many as are expected, and what is going on in words. */
function Loading({ count }: { count: number }) {
  const { t } = useTranslation('shell');
  return (
    <>
      <p role="status" className="m-0 text-sm text-muted-foreground">
        {t('moduleSettings.loading')}
      </p>
      {Array.from({ length: count }, (_, n) => (
        <Card key={n} aria-hidden="true" className="gap-0 py-4">
          <CardContent className="flex flex-col gap-3 px-4">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-9 w-full" />
          </CardContent>
        </Card>
      ))}
    </>
  );
}
