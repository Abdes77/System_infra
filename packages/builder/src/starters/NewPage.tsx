// The menu "New page" above the builder's page list (QU10.7): the starters the company's features
// allow, each asking its record type in a dialog. The new page is added to the draft and opened.
// Without a starter to offer there is no menu.
import { text, useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Label,
} from '@erp/ui';
import { type FormEvent, type RefObject, useId, useMemo, useRef, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { FormLookupsProvider, RecordTypePicker } from '../forms/index.ts';
import { lookupsOf } from '../page-editor/lookups.ts';
import { typesOf } from '../schema-editor/model.ts';
import { type Starter, starters } from './model.ts';

const NO_IDS: ReadonlySet<string> = new Set();
/** 36 px, on the phone 44 px. */
const TOUCH = 'max-sm:h-11';

export function NewPage() {
  const { t } = useTranslation('builder');
  const { features } = useBuilder();
  const [starter, setStarter] = useState<Starter | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const made = useRef(false);
  const sending = useRef(false);
  const offered = starters.filter((s) => features.includes(s.feature));
  if (offered.length === 0) return null;
  return (
    <div data-slot="new-page">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} type="button" variant="outline" className={`w-full ${TOUCH}`}>
            {t('starters.new')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {offered.map((s) => (
            <DropdownMenuItem
              key={s.key}
              data-starter={s.key}
              className="min-h-9 max-sm:min-h-11"
              onSelect={() => {
                made.current = false;
                setStarter(s);
              }}
            >
              {t(`starters.${s.key}.menu`)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={starter !== null}
        // Not while the page is sent: it would be made and opened all the same.
        onOpenChange={(open) => !open && !sending.current && setStarter(null)}
      >
        {starter ? (
          <DialogContent
            showCloseButton={false}
            // The menu that opened the dialog is gone: the focus goes back to its button, or, when
            // a page was made, to that page's heading (on a phone it is far below the list).
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const heading = made.current
                ? trigger.current
                    ?.closest('[data-slot="page-editor"]')
                    ?.querySelector<HTMLElement>('[data-slot="page-heading"]')
                : null;
              (heading ?? trigger.current)?.focus();
            }}
          >
            <StarterForm
              starter={starter}
              sending={sending}
              onDone={(added) => {
                made.current = added;
                setStarter(null);
              }}
            />
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}

interface StarterFormProps {
  starter: Starter;
  /** True while the draft is asked to take the page. */
  sending: RefObject<boolean>;
  /** The dialog closes; `added` says whether a page was made. */
  onDone(added: boolean): void;
}

function StarterForm({ starter, sending, onDone }: StarterFormProps) {
  const { t, i18n } = useTranslation('builder');
  const { store, registry, setPageId, features } = useBuilder();
  const prefix = useKeyPrefix();
  const typeFieldId = useId();
  const messageId = useId();
  const menuId = useId();
  const [toMenu, setToMenu] = useState(true);
  const [typeId, setTypeId] = useState<string | undefined>();
  const [missing, setMissing] = useState(false);
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const lookups = useMemo(() => lookupsOf(store.objects), [store.objects]);
  const types = useMemo(() => typesOf(store.objects, NO_IDS), [store.objects]);
  const type = types.find((x) => x.id === typeId);
  const asks = starter.needsType !== 'no';
  const impossible = starter.needsType === 'yes' && types.length === 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    if (starter.needsType === 'yes' && !type) {
      setMissing(true);
      return;
    }
    // A title in English, as the pages made for a record type have (`SchemaEditor`).
    const english = i18n.getFixedT('en', 'builder');
    const name = type ? text(type.body.name, 'en') || type.key : undefined;
    const title =
      name === undefined
        ? english(`starters.${starter.key}.titleNone`)
        : english(`starters.${starter.key}.title`, { name, interpolation: { escapeValue: false } });
    const { ops, pageId } = starter.ops({
      type,
      title: { en: title },
      takenKeys: new Set(store.pages.map((p) => p.key)),
      prefix,
      registry,
      objects: store.objects,
      features,
      toMenu,
    });
    sending.current = true;
    setBusy(true);
    setRefused(false);
    const added = await store.applyOps(ops);
    sending.current = false;
    setBusy(false);
    if (!added) {
      setRefused(true);
      return;
    }
    setPageId(pageId);
    onDone(true);
  }

  return (
    <form data-slot="starter-form" className="flex flex-col gap-4" onSubmit={submit} noValidate>
      <DialogHeader>
        <DialogTitle>{t(`starters.${starter.key}.menu`)}</DialogTitle>
        <DialogDescription>{t(`starters.${starter.key}.about`)}</DialogDescription>
      </DialogHeader>
      {impossible ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('starters.noTypes')}
        </p>
      ) : asks ? (
        <div className="flex flex-col gap-1 max-sm:[&_select]:h-11">
          <Label htmlFor={typeFieldId}>
            {t(starter.needsType === 'optional' ? 'starters.typeOptional' : 'starters.type')}
          </Label>
          <FormLookupsProvider lookups={lookups}>
            <RecordTypePicker
              id={typeFieldId}
              value={typeId}
              optional={starter.needsType === 'optional'}
              errors={missing ? [t('starters.chooseType')] : []}
              onChange={(value) => {
                setTypeId(value);
                setMissing(false);
              }}
            />
          </FormLookupsProvider>
        </div>
      ) : null}
      {starter.menu && !impossible ? (
        <div className="flex flex-col gap-1">
          <label className="flex min-h-9 items-center gap-2 text-sm max-sm:min-h-11">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={toMenu}
              aria-describedby={toMenu ? undefined : menuId}
              onChange={(e) => setToMenu(e.target.checked)}
            />
            {t(`starters.${starter.key}.addToMenu`)}
          </label>
          {toMenu ? null : (
            <p id={menuId} role="status" className="text-sm text-muted-foreground">
              {t(`starters.${starter.key}.notInMenu`)}
            </p>
          )}
        </div>
      ) : null}
      {refused && store.error ? (
        <p id={messageId} role="alert" className="text-sm text-destructive">
          {store.error}
        </p>
      ) : null}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          className={TOUCH}
          disabled={busy}
          onClick={() => onDone(false)}
        >
          {t('starters.cancel')}
        </Button>
        <Button type="submit" className={TOUCH} disabled={busy || impossible}>
          {t('starters.create')}
        </Button>
      </DialogFooter>
    </form>
  );
}
