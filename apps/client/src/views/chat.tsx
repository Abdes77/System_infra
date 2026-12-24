// `/chat`: the AI chat as a page of its own (feature `ai.chat`), with the chat block of the
// registry under the page's heading. The block stands on no page of the configuration, so it is
// drawn by `BlockBoundary` alone. A workspace whose plan has no AI chat is told so.
// The route passes the app's registry of `views/shell.tsx`, and the features come from the block
// runtime (its `me.get`, which `BlockBoundary` reads too): an import of the shell or of `api.ts`
// here would split the shell's first load into more files and make it larger (K6).
import { BlockBoundary, type BlockRegistry, loadBlock, useBlockRuntime } from '@erp/blocks';
import type { BlockNode } from '@erp/config';
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import type { QueryClient } from '@tanstack/react-query';
import type { PageMe } from '../page-chunk';

const FEATURE = 'ai.chat';

/** One node for the life of the app: a new one would start the block anew. */
const NODE: BlockNode = { id: newId(), type: 'chat', v: 1, settings: {} };

/** The block's code, before the page shows; only for a workspace that has the chat. */
export async function loadData(
  me: PageMe,
  _client: QueryClient,
  registry: BlockRegistry,
): Promise<void> {
  const def = registry.get(NODE.type);
  if (def && me.features.includes(FEATURE)) await loadBlock(def);
}

export function ChatPage({ registry }: { registry: BlockRegistry }) {
  const { t } = useTranslation('shell');
  const { features } = useBlockRuntime('ChatPage');
  return (
    <section className="flex max-w-4xl flex-col gap-6" aria-labelledby="chat-title">
      <h1 id="chat-title" className="text-xl font-semibold">
        {t('chat.title')}
      </h1>
      {features.includes(FEATURE) ? (
        <BlockBoundary registry={registry} node={NODE} />
      ) : (
        <p data-slot="chat-not-in-plan" className="text-sm text-muted-foreground">
          {t('chat.notInPlan')}
        </p>
      )}
    </section>
  );
}
