// What becomes of a message the console sent. It is taken in by a job, so its record is read
// again every second until it is there, at most 60 seconds; its conversation is then listed again
// every 3 seconds. Both wait while the page is hidden and stop when the console closes. Every
// read is made as the member: their record rights decide. Between the two factors of a sign-in,
// also one in another tab, a read waits like every other the page makes by itself (`whenAwake`);
// one that waited is not made once the console closed meanwhile, or the page is somebody else's.
import { whenAwake } from '@erp/runtime';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode } from '../../../../api';

export const RECORD_EVERY_MS = 1_000;
export const RECORD_WAIT_MS = 60_000;
export const LIST_EVERY_MS = 3_000;

export type Message = Awaited<ReturnType<typeof api.inbox.messages.list>>['items'][number];

/** Where the message records of the workspace are; null while they cannot be read. */
export interface MessagePlace {
  typeId: string;
  /** The id of the field that names the conversation. */
  conversationField: string;
}

/**
 * Calls `read` now and then `everyMs` after each answer, until it answers true; never while the
 * page is hidden, and at once when it is shown again. The returned function ends it.
 */
function poll(read: (alive: () => boolean) => Promise<boolean>, everyMs: number): () => void {
  let live = true;
  let asleep = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    if (!live) return;
    if (document.visibilityState === 'hidden') {
      asleep = true;
      return;
    }
    const done = await read(() => live);
    if (!live || done) return;
    timer = setTimeout(run, everyMs);
  };
  const shown = () => {
    if (!asleep || document.visibilityState === 'hidden') return;
    asleep = false;
    void run();
  };
  document.addEventListener('visibilitychange', shown);
  void run();
  return () => {
    live = false;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', shown);
  };
}

/**
 * A read of a poll, once the page is awake. Undefined, and nothing is asked, when the poll ended
 * while it waited: whoever is signed in by then did not open this console.
 */
const awake = <T>(alive: () => boolean, read: () => Promise<T>): Promise<T | undefined> =>
  whenAwake(() => (alive() ? read() : undefined));

export function useTestConversation(place: MessagePlace | null) {
  // The message waited for; `round` starts the wait anew ("Look again").
  const [waited, setWaited] = useState<{ id: string; round: number } | null>(null);
  const [late, setLate] = useState<{ error: unknown } | null>(null);
  const [refused, setRefused] = useState(false);
  const [listed, setListed] = useState<{ id: string; round: number } | null>(null);
  const [messages, setMessages] = useState<{ of: string; items: Message[] } | null>(null);
  const [listError, setListError] = useState<unknown>(null);
  const lastError = useRef<unknown>(null);

  const typeId = place?.typeId;
  const conversationField = place?.conversationField;

  useEffect(() => {
    if (waited === null || typeId === undefined || conversationField === undefined) return;
    lastError.current = null;
    const stop = poll(async (alive) => {
      try {
        const row = await awake(alive, () => api.records.get({ typeId, id: waited.id }));
        if (row === undefined || !alive()) return true;
        lastError.current = null;
        if (row === null) return false;
        const conversation = row.values[conversationField];
        clearTimeout(deadline);
        setWaited(null);
        // A record without its conversation: the field is hidden from this member.
        if (typeof conversation !== 'string') setRefused(true);
        else setListed((now) => ({ id: conversation, round: (now?.round ?? 0) + 1 }));
        return true;
      } catch (error) {
        if (!alive()) return true;
        if (errorCode(error) === 'FORBIDDEN') {
          clearTimeout(deadline);
          setWaited(null);
          setRefused(true);
          return true;
        }
        // `NOT_FOUND` looks like "not here yet"; anything else may pass as well.
        lastError.current = errorCode(error) === 'NOT_FOUND' ? null : error;
        return false;
      }
    }, RECORD_EVERY_MS);
    const deadline = setTimeout(() => {
      stop();
      setLate({ error: lastError.current });
    }, RECORD_WAIT_MS);
    return () => {
      clearTimeout(deadline);
      stop();
    };
  }, [waited, typeId, conversationField]);

  const listedId = listed?.id;
  const round = listed?.round;
  useEffect(() => {
    if (listedId === undefined || typeId === undefined) return;
    return poll(async (alive) => {
      try {
        const page = await awake(alive, () =>
          api.inbox.messages.list({ conversationId: listedId }),
        );
        if (page === undefined || !alive()) return true;
        // Newest first from the server; a draft is not yet part of the conversation.
        const items = page.items.filter((m) => m.deliveryState?.state !== 'draft').reverse();
        setMessages({ of: listedId, items });
        setListError(null);
        return false;
      } catch (error) {
        if (!alive()) return true;
        if (errorCode(error) === 'FORBIDDEN') {
          setRefused(true);
          return true;
        }
        setListError(error);
        return false;
      }
    }, LIST_EVERY_MS);
  }, [listedId, round, typeId]);

  return {
    /** A sent message is waited for, and the 60 seconds are not over; never without a place. */
    waiting: place !== null && waited !== null && late === null,
    /** The 60 seconds are over without the record; `error` is why the last read failed. */
    late: place === null || waited === null ? null : late,
    /** The server refused this member a read. */
    refused,
    /** The conversation's messages, oldest first; null before the first answer. */
    messages: messages !== null && messages.of === listedId ? messages.items : null,
    /** A conversation is listed. */
    listing: listedId !== undefined,
    listError: listedId === undefined ? null : listError,
    /** Waits for the record of a message just sent. */
    follow(id: string) {
      setLate(null);
      setWaited({ id, round: 0 });
    },
    lookAgain() {
      setLate(null);
      setWaited((now) => now && { id: now.id, round: now.round + 1 });
    },
    readList() {
      setListed((now) => now && { id: now.id, round: now.round + 1 });
    },
  };
}
