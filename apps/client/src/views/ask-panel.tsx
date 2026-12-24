// The panel of the "Ask" button: the registry's chat block in a drawer at the end side, over the
// page the user is on. The shell draws it from the first press on, so nothing of the chat is
// loaded before. The conversation is the state of the chat block, which therefore stays mounted
// while the panel is closed: it is drawn into an element of its own that the open drawer takes in.
import { BlockBoundary, type BlockRegistry, loadBlock } from '@erp/blocks';
import type { BlockNode } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@erp/ui';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const CHAT: BlockNode = { id: 'ask', type: 'chat', v: 1, settings: {} };

export interface AskPanelProps {
  registry: BlockRegistry;
  open: boolean;
  onClose: () => void;
}

export function AskPanel({ registry, open, onClose }: AskPanelProps) {
  const { t } = useTranslation('shell');
  const [home] = useState(() => {
    const element = document.createElement('div');
    // The input stays in sight under a long conversation.
    element.className =
      'px-4 pb-4 [&_form]:sticky [&_form]:bottom-0 [&_form]:bg-background [&_form]:py-2';
    return element;
  });
  const [chat, setChat] = useState<BlockNode | null>(null);
  // The block is drawn once its code is there (a block drawn while it loads begins anew when it is
  // drawn again, which would lose the conversation). A failed load shows the block's own message;
  // the next opening tries again.
  useEffect(() => {
    const definition = registry.get(CHAT.type);
    if (!open || !definition || home.querySelector('input')) return;
    let current = true;
    void loadBlock(definition).then(() => {
      if (current) setChat({ ...CHAT });
    });
    return () => {
      current = false;
    };
  }, [open, registry, home]);
  /** Puts the focus into the chat's input; false while there is none. */
  const focusInput = () => {
    const input = home.isConnected ? home.querySelector('input') : null;
    input?.focus();
    return input !== null;
  };
  // Only when the chat has just been drawn.
  useEffect(() => void (chat && focusInput()), [chat]);
  return (
    <>
      {chat ? createPortal(<BlockBoundary registry={registry} node={chat} />, home) : null}
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <SheetContent
          side="end"
          closeLabel={t('common:close')}
          aria-describedby={undefined}
          data-ask-panel=""
          className="w-full overflow-y-auto sm:max-w-md"
          onOpenAutoFocus={(event) => {
            if (focusInput()) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.querySelector<HTMLElement>('[data-slot="ask-button"]')?.focus();
          }}
          // In React the chat stands beside the drawer, not in it: a press in it is no press outside.
          onPointerDownOutside={(event) => {
            if (home.contains(event.target as Node)) event.preventDefault();
          }}
        >
          <SheetHeader>
            <SheetTitle>{t('ask')}</SheetTitle>
          </SheetHeader>
          {chat ? null : (
            <p role="status" className="px-4 text-sm text-muted-foreground">
              {t('common:loading')}
            </p>
          )}
          <div ref={(element) => element?.append(home)} />
        </SheetContent>
      </Sheet>
    </>
  );
}
