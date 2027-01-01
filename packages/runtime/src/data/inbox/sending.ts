// Sending once (TUI17, QU17.9): one id per unchanged input, repeated after no answer; an answered
// refusal gives the text back to the draft. Nothing here says "not sent" before the server did.
import type {
  InboxAttempt,
  InboxInput,
  InboxLeadItem,
  InboxMessageItem,
  InboxSendResult,
} from '@erp/blocks';
import { RuntimeDataError } from '../errors.ts';
import { inboxLeadKey, inboxTimelineKey } from '../keys.ts';
import { attemptFor, once, type Refusal, repeated, toRefusal } from '../live/attempts.ts';
import type { InboxLayer } from './layer.ts';
import { changePages, withItem } from './pages.ts';

/** How far the clocks of the member's device and of the server may be apart. */
const CLOCKS_MS = 600_000;

/** The messages that were loaded when an attempt began: it is none of them. */
interface Known {
  ids: ReadonlySet<string>;
  /** The newest one's time (milliseconds, the server's clock); 0 without one. */
  newest: number;
}
const knownOf = (commandId: string): string => `inbox.known.${commandId}`;

/** As the server sends it: it trims a text, so these are the same message. */
const asTaken = (input: InboxInput): InboxInput =>
  'text' in input ? { ...input, text: input.text.trim() } : input;

export function createSending(layer: InboxLayer) {
  const { client, cache, tenantId, userId, inbox, memory } = layer;
  const { draftOf, patchDraft, attemptsOf, setAttempts, fieldOf } = layer;

  const find = (leadId: string, commandId: string): InboxAttempt | undefined =>
    attemptsOf(leadId).find((a) => a.commandId === commandId);
  const setState = (leadId: string, commandId: string, state: InboxAttempt['state']): void =>
    setAttempts(
      leadId,
      attemptsOf(leadId).map((a) => (a.commandId === commandId ? { ...a, state } : a)),
    );
  const end = (leadId: string, commandId: string): void => {
    setAttempts(
      leadId,
      attemptsOf(leadId).filter((a) => a.commandId !== commandId),
    );
    memory.set(knownOf(commandId), undefined);
  };

  /** Moves what is pressed out of the draft. */
  const takeFromDraft = (leadId: string, input: InboxInput): void => {
    const { text, template } = draftOf(leadId);
    if ('text' in input) {
      if (text.trim() === input.text.trim()) patchDraft(leadId, { text: '' });
      return;
    }
    const { name, language } = input.template;
    if (template?.name === name && template.language === language) {
      patchDraft(leadId, { template: null });
    }
  };
  /**
   * Puts it back: a text before what was typed since, a template where none was chosen since, else
   * its values for when it is chosen again.
   */
  const giveBack = (leadId: string, { input }: InboxAttempt): void => {
    const draft = draftOf(leadId);
    if ('text' in input) {
      const parts = [input.text, draft.text].filter((t) => t.trim() !== '');
      patchDraft(leadId, { text: parts.join('\n\n') });
    } else {
      const { name, language, params } = input.template;
      // The parameters of a list are named `1` to `n`.
      const values = Array.isArray(params)
        ? Object.fromEntries(params.map((value, i) => [String(i + 1), value]))
        : params;
      const template = { name, language, values };
      const others = draft.returned?.filter((r) => r.name !== name || r.language !== language);
      patchDraft(
        leadId,
        draft.template ? { returned: [...(others ?? []), template] } : { template },
      );
    }
  };

  /** Only the fields of the contract: a template's `preview` is not one. */
  const call = (leadId: string, { commandId, input }: InboxAttempt): Promise<InboxMessageItem> => {
    const to = { leadId, conversationId: input.conversationId, commandId };
    if ('text' in input) return inbox.messages.send({ ...to, text: input.text });
    const { name, language, params } = input.template;
    return inbox.messages.send({ ...to, template: { name, language, params } });
  };

  /** The member's message of this attempt in the timeline read now. Rejects when nobody can tell. */
  const findSent = async (
    leadId: string,
    { commandId, input, at }: InboxAttempt,
  ): Promise<InboxMessageItem | undefined> => {
    const known = memory.get<Known>(knownOf(commandId));
    const message = layer.types().message;
    const isSame = (item: InboxMessageItem): boolean => {
      const body = String(fieldOf(item, 'body') ?? '').trim();
      if ('text' in input) return body === input.text.trim();
      const { name, language, preview } = input.template;
      return message?.field('template_name')
        ? fieldOf(item, 'template_name') === name &&
            fieldOf(item, 'template_language') === language &&
            (preview === null || body === preview.trim())
        : body === preview?.trim();
    };
    const cannotTell = (why: string) => toRefusal(new RuntimeDataError('UNKNOWN', why));
    if (!message?.field('body') || !message.field('sent_at')) {
      throw cannotTell('The text or the time of the messages is hidden');
    }
    const pressed = Date.parse(at);
    // Later than what was loaded is later than the press, however wrong the device's clock is.
    const from = Math.min(pressed - CLOCKS_MS, known?.newest ?? Number.POSITIVE_INFINITY);
    const { found } = await layer.search(
      leadId,
      (item) =>
        item.conversationId === input.conversationId &&
        item.deliveryState?.direction === 'out' &&
        item.deliveryState.state !== 'draft' &&
        !known?.ids.has(item.row.id) &&
        Date.parse(layer.order.at(item)) >= from &&
        (!message.field('author_user') || fieldOf(item, 'author_user') === userId) &&
        isSame(item),
      from,
    );
    // Nothing was loaded at the press, and this one stands shortly before it: an older message, or
    // this one by the server's clock.
    if (found && !known && Date.parse(layer.order.at(found)) < pressed) {
      throw cannotTell('The clocks may differ');
    }
    return found;
  };

  const attempt = async (leadId: string, pressed: InboxAttempt): Promise<InboxSendResult> => {
    const { commandId } = pressed;
    // Whether an earlier call of this id may have taken effect.
    let unsure = pressed.state === 'unknown';
    setState(leadId, commandId, 'sending');
    const notKnown = (): InboxSendResult => {
      setState(leadId, commandId, 'unknown');
      return { result: 'unknown' };
    };
    let item: InboxMessageItem | undefined;
    try {
      item = await repeated(
        () => call(leadId, pressed),
        () => {
          unsure = true;
          // Signed out meanwhile: nothing of the member before goes out under the next one.
          return find(leadId, commandId) !== undefined;
        },
      );
    } catch (error) {
      const refusal = error as Refusal;
      // Given up for the member before: whether it was sent is not known here.
      if (refusal.noAnswer || !cache.mine()) return notKnown();
      if (unsure) {
        // The server checks the window, the channel and the template before it looks for the id, so
        // this refusal says nothing about the call before.
        try {
          item = await findSent(leadId, pressed);
        } catch {
          return notKnown();
        }
        // Nor does the timeline then: the server answers `NOT_FOUND` while the call before is still
        // storing the message, and for a conversation whose messages it does not show the member.
        if (!item && refusal.code === 'NOT_FOUND') return notKnown();
      }
      if (!item) {
        if (find(leadId, commandId)) {
          giveBack(leadId, pressed);
          end(leadId, commandId);
        }
        layer.rereadOptions();
        return { result: 'refused', error: refusal };
      }
    }
    if (find(leadId, commandId)) {
      const sent = item;
      // The message first, then the end of the attempt: neither is missing for a moment.
      await changePages<InboxMessageItem>(
        client,
        inboxTimelineKey(tenantId, userId, leadId),
        (items) => withItem(items, sent, layer.order),
      );
      end(leadId, commandId);
      await unread(leadId);
    }
    void client.invalidateQueries({ queryKey: inboxLeadKey(tenantId, userId, leadId) });
    layer.rereadOptions();
    return { result: 'sent' };
  };
  const press = (leadId: string, pressed: InboxAttempt): Promise<InboxSendResult> =>
    once(client, `send ${pressed.commandId}`, () => attempt(leadId, pressed));

  /** Shows a message as it is now, also below the newest page, which alone is polled. */
  const reread = async (leadId: string, messageId: string): Promise<void> => {
    const isIt = (item: InboxMessageItem): boolean => item.row.id === messageId;
    const shown = layer.loadedOf(leadId)?.find(isIt);
    if (!shown) return;
    try {
      const { found } = await layer.search(leadId, isIt, Date.parse(layer.order.at(shown)));
      if (!found) return;
      await changePages<InboxMessageItem>(
        client,
        inboxTimelineKey(tenantId, userId, leadId),
        (items) => items.map((i) => (isIt(i) ? found : i)),
      );
    } catch {
      // What is shown stays; the polling goes on.
    }
  };

  /** The lead has nothing unread in the lists that are loaded. */
  const unread = async (leadId: string): Promise<void> => {
    await Promise.all(
      layer
        .listKeys()
        .map((key) =>
          changePages<InboxLeadItem>(client, key, (items) =>
            items.some((i) => i.row.id === leadId && i.unreadCount > 0)
              ? items.map((i) => (i.row.id === leadId ? { ...i, unreadCount: 0 } : i))
              : items,
          ),
        ),
    );
  };

  return {
    async send(leadId: string, input: InboxInput): Promise<InboxSendResult> {
      const attempts = attemptsOf(leadId);
      // The same input without an answer, under way or not known, is the same message.
      const same = attempts.find((a) => {
        const before = { ...a, input: asTaken(a.input) };
        return attemptFor(before, asTaken(input)) === before;
      });
      takeFromDraft(leadId, input);
      if (same) return press(leadId, same);
      const loaded = layer.loadedOf(leadId);
      const pressed: InboxAttempt = {
        ...attemptFor(undefined, input),
        at: new Date().toISOString(),
        state: 'sending',
      };
      const known = loaded && {
        ids: new Set(loaded.map((i) => i.row.id)),
        newest: loaded[0] ? Date.parse(layer.order.at(loaded[0])) : 0,
      };
      memory.set<Known>(knownOf(pressed.commandId), known);
      setAttempts(leadId, [...attempts, pressed]);
      return press(leadId, pressed);
    },

    async repeat(leadId: string, commandId: string): Promise<InboxSendResult> {
      const pressed = find(leadId, commandId);
      if (pressed) return press(leadId, pressed);
      const error = new RuntimeDataError('NOT_FOUND', 'This attempt has ended');
      return { result: 'refused', error: toRefusal(error) };
    },

    async retry(leadId: string, messageId: string): Promise<void> {
      const name = `inbox.retry.${messageId}`;
      const timelineKey = inboxTimelineKey(tenantId, userId, leadId);
      await once(client, `${tenantId} ${userId} ${name}`, async () => {
        let state = 'queued';
        try {
          const answer = await repeated(
            () => inbox.messages.retry({ messageId }),
            () => {
              // Kept over the press: the next one may be answered "not failed".
              memory.set(name, true);
              return cache.mine();
            },
          );
          state = answer.state;
        } catch (error) {
          const { refusal, noAnswer } = error as Refusal;
          if (noAnswer || refusal === 'inbox_not_failed') void reread(leadId, messageId);
          // Not failed any more: the call without an answer was taken.
          if (refusal !== 'inbox_not_failed' || !memory.get(name)) throw error;
          memory.set(name, undefined);
          return;
        }
        memory.set(name, undefined);
        await changePages<InboxMessageItem>(client, timelineKey, (items) =>
          items.map((i) =>
            i.row.id === messageId && i.deliveryState
              ? { ...i, deliveryState: { ...i.deliveryState, state, errorCode: null } }
              : i,
          ),
        );
      });
    },

    async markRead(leadId: string): Promise<void> {
      await repeated(() => inbox.leads.markRead({ leadId }), cache.mine);
      await unread(leadId);
    },
  };
}
