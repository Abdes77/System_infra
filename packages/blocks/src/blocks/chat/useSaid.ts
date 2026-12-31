// What the block's one live region says: that a question is on its way, the answer that arrived
// (once: its text, then what else it holds), the title of a conversation that was opened, and what
// became of a proposal that was decided.
import { useTranslation } from '@erp/i18n';
import { useEffect, useRef, useState } from 'react';
import { type AnswerInline, parseAnswerText } from './markup.ts';
import { answerNotice, type ShownMessage, textOf } from './shown.ts';
import type { ConversationView } from './useConversation.ts';

const words = (nodes: AnswerInline[]): string =>
  nodes.map((n) => (n.kind === 'text' ? n.text : words(n.children))).join('');

/** The text of an answer without its markup. */
export const plainText = (text: string): string =>
  parseAnswerText(text)
    .flatMap((b) => (b.kind === 'list' ? b.items.map(words) : [words(b.children)]))
    .join(' ');

/** The parts that are counted, in the order they are said. */
const COUNTED = ['table', 'chart', 'record', 'proposal'] as const;

type Translate = (key: string, values?: { count: number }) => string;

function sentence(message: ShownMessage, t: Translate): string {
  const notice = answerNotice(message);
  const counts = COUNTED.flatMap((kind) => {
    const count = message.parts.filter((p) => p.kind === kind).length;
    return count > 0 ? [t(`chat.said.${kind}`, { count })] : [];
  });
  return [
    t('chat.assistant'),
    ...(notice ? [t(`chat.${notice}`)] : []),
    plainText(textOf(message.parts)),
    ...counts,
  ]
    .filter((s) => s !== '')
    .join(' ');
}

export function useSaid(
  { arrived, pending, status, title }: ConversationView,
  told: string,
): string {
  const { t } = useTranslation('records');
  const [said, setSaid] = useState('');
  const before = useRef(status);
  const thinking = t('chat.thinking');
  const answer = arrived ? sentence(arrived, (key, values) => t(key, values ?? {})) : null;

  useEffect(() => {
    const opened = before.current === 'loading' && status === 'ready';
    before.current = status;
    if (pending) setSaid(thinking);
    else if (answer !== null) setSaid(answer);
    else setSaid(opened ? title : '');
  }, [pending, answer, status, title, thinking]);

  // After the effect above: a decision whose reading takes the answer away is the newer word.
  const toldBefore = useRef(told);
  useEffect(() => {
    if (toldBefore.current === told) return;
    const before = toldBefore.current;
    toldBefore.current = told;
    // One that is over is taken away, but not what was said after it.
    setSaid((now) => (told !== '' || now === before ? told : now));
  }, [told]);
  return said;
}
