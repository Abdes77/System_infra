// "Add a channel": the button, the choice of a kind, and the form of the chosen kind. Off with a
// sentence while the workspace is read-only or already has as many channels as it may. While the
// inbox is not connected a sentence stands in place of the button; a form that is open stays, or
// the refusal that said so (`inbox_not_bound`) would take what was typed with it.
import { useTranslation } from '@erp/i18n';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@erp/ui';
import { useId, useRef, useState } from 'react';
import type { PageMe } from '../../../page-chunk';
import {
  CHANNEL_KINDS,
  type ChannelKind,
  form,
  isAvailable,
  kindText,
  kindWord,
  offeredKinds,
} from './kinds';
import { ActionButton } from './parts/action-button';

/** As many channels as the server lets a workspace have (`inbox_channel_limit`). */
export const MAX_CHANNELS = 20;

export function AddChannel({
  me,
  bound,
  count,
  readOnlyId,
}: {
  me: PageMe;
  /** Whether the inbox is connected: without that no channel can be added. */
  bound: boolean;
  count: number;
  /** The id of the read-only sentence, while the workspace is read-only. */
  readOnlyId: string | undefined;
}) {
  const { t } = useTranslation('channels');
  const limitId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<ChannelKind | null>(null);
  // The name of a connection a cancelled form could not remove.
  const [left, setLeft] = useState<string | null>(null);
  const kinds = offeredKinds(me.features);
  if (bound && kinds.length === 0) return null;
  const full = count >= MAX_CHANNELS;
  const Form = chosen === null ? undefined : form(chosen);
  return (
    <div data-slot="add-channel" className="flex flex-col items-start gap-1">
      {bound ? (
        <ActionButton
          ref={button}
          offBecause={readOnlyId ?? (full ? limitId : undefined)}
          onClick={() => {
            setLeft(null);
            setChoosing(true);
          }}
        >
          {t('list.add')}
        </ActionButton>
      ) : (
        <p data-slot="connect-first" className="m-0 text-sm text-muted-foreground">
          {t('list.connectFirst')}
        </p>
      )}
      {bound && full ? (
        <p id={limitId} data-slot="channel-limit" className="m-0 text-[13px] text-muted-foreground">
          {t('list.limit', { max: MAX_CHANNELS })}
        </p>
      ) : null}
      <p
        role="alert"
        data-slot="connection-left"
        className="m-0 text-sm text-destructive empty:absolute"
      >
        {left === null ? '' : t('meta.left', { name: left })}
      </p>
      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent
          closeLabel={t('common:close')}
          onCloseAutoFocus={(event) => {
            // No trigger of its own, so the way back is ours; a chosen kind's form takes the focus.
            event.preventDefault();
            if (chosen === null) button.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('list.chooseTitle')}</DialogTitle>
            <DialogDescription>{t('list.chooseText')}</DialogDescription>
          </DialogHeader>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {kinds.map((kind) => {
              const Icon = CHANNEL_KINDS[kind].icon;
              const off = isAvailable(kind, me.features) ? undefined : `${limitId}-${kind}`;
              return (
                <li key={kind}>
                  <button
                    type="button"
                    data-kind={kind}
                    aria-disabled={off !== undefined || undefined}
                    aria-describedby={off}
                    className="flex w-full items-start gap-3 rounded-xl border bg-card p-3.5 text-start text-card-foreground outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    onClick={() => {
                      if (off !== undefined) return;
                      setChosen(kind);
                      setChoosing(false);
                    }}
                  >
                    <Icon className="mt-0.5 size-5 shrink-0" />
                    <span className="flex flex-col">
                      <span className="text-[15px] font-bold">{t(kindWord(kind))}</span>
                      <span className="text-[13px] text-muted-foreground">{t(kindText(kind))}</span>
                      {off === undefined ? null : (
                        <span
                          id={off}
                          data-slot="kind-unavailable"
                          className="text-[13px] font-semibold"
                        >
                          {t('meta.unavailable')}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </DialogContent>
      </Dialog>
      {Form && chosen !== null ? (
        <Form
          kind={chosen}
          me={me}
          returnFocus={button}
          onClose={() => setChosen(null)}
          onLeft={setLeft}
        />
      ) : null}
    </div>
  );
}
