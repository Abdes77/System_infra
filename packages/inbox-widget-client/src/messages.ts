// The one ordered list a visitor sees: what the server lists, then the visitor's own messages it
// does not list yet. It knows nothing of calls; client.ts tells it what happened.
//
// Ported from the owner's repository Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/widget-embed/src/browser/main.ts (`remember`
// in `boot`, and the local messages of `sendText`).

import { LOCAL_ID, type WidgetAuthor, type WidgetListItem } from './wire.ts';

export interface WidgetMessage {
  id: string;
  author: WidgetAuthor;
  body: string;
  /** ISO instant. */
  at: string;
  state: 'sent' | 'sending' | 'failed';
}

/** One attempt to send: the session it went to and its place among everything that happened. */
interface Attempt {
  session: number;
  tick: number;
}

/** A message of this client that the server has not listed yet. */
export interface OwnMessage {
  /** `local:<n>`, then the server's id once the send was answered. */
  id: string;
  readonly body: string;
  readonly at: string;
  state: WidgetMessage['state'];
  /** The request under way or the last one; null while it waits for its turn. */
  attempt: Attempt | null;
  /** The first attempt whose answer was lost: the server may have that one. */
  lost: Attempt | null;
}

interface Listed {
  item: WidgetListItem;
  time: number;
  /** When it was first seen; also its arrival. */
  tick: number;
  /** It took the place of a failed message, and can do so once. */
  matched: boolean;
}

export interface MessageList {
  view(): WidgetMessage[];
  /** A new message of the visitor, waiting to be sent. */
  add(body: string, at: string): OwnMessage;
  /** The failed message with this id. */
  failed(id: string): OwnMessage | undefined;
  /** A failed message waits to be sent again, in its place. */
  again(own: OwnMessage): void;
  /** Its request goes out now. */
  begin(own: OwnMessage): void;
  answered(own: OwnMessage, id: string): void;
  fail(own: OwnMessage, answerLost: boolean): void;
  remove(own: OwnMessage): void;
  /** A page of the list; `more` when it says there is more to ask. True if it holds a new id. */
  take(items: readonly WidgetListItem[], more: boolean): boolean;
  /** Everything listed so far was shown to the visitor. */
  show(): void;
  /** Something by the team or the assistant was listed since. */
  unread(): boolean;
  /** A new session: the server's messages of the old one are out of reach. */
  forget(): void;
  /** Perhaps another session: the next page tells whether the list goes on or is replaced. */
  doubt(): void;
}

export function createMessageList(): MessageList {
  const listed = new Map<string, Listed>();
  let own: OwnMessage[] = [];
  /** Every id a send of this client was answered with. */
  const ownIds = new Set<string>();
  let locals = 0;
  let tick = 0;
  /** The tick of the last `show`. */
  let shown = 0;
  /** Counts the sessions, as far as the client can tell them apart. */
  let session = 0;
  /** Messages sent to a session before this one cannot appear in the list any more. */
  let reachable = 0;
  let doubtful = false;

  /** A listed message takes the place of a failed one that turns out to have arrived. */
  const match = (): void => {
    for (const entry of listed.values()) {
      const { id, author, body } = entry.item;
      if (entry.matched || author !== 'customer' || ownIds.has(id)) continue;
      // It may be the one under way: its answer will tell.
      const underWay = own.some(
        (o) => o.state === 'sending' && o.body === body && o.attempt && o.attempt.tick < entry.tick,
      );
      if (underWay) continue;
      const arrived = own.find(
        (o) =>
          o.state === 'failed' &&
          o.body === body &&
          o.lost &&
          o.lost.session >= reachable &&
          o.lost.tick < entry.tick,
      );
      if (!arrived) continue;
      entry.matched = true;
      own = own.filter((o) => o !== arrived);
    }
  };

  /** After a doubt: without one id in common this is another conversation, so it replaces ours. */
  const decide = (items: readonly WidgetListItem[]): void => {
    const before = (o: OwnMessage) =>
      o.state === 'sent' && o.attempt !== null && o.attempt.session < session;
    const ours = new Set([...listed.keys(), ...own.filter(before).map((o) => o.id)]);
    // Nothing listed before nor now: the messages answered but not listed yet leave it open.
    if (listed.size === 0 && items.length === 0) return;
    doubtful = false;
    if (ours.size === 0 || items.some((item) => ours.has(item.id))) return;
    reachable = session;
    listed.clear();
    own = own.filter((o) => !before(o));
  };

  return {
    view() {
      const entries = [...listed.values()];
      // Its result is not used: a page's own `sort` may give none.
      entries.sort((a, b) => a.time - b.time || a.tick - b.tick);
      const server = entries.map(({ item }): WidgetMessage => ({ ...item, state: 'sent' }));
      const local = own.map(
        ({ id, body, at, state }): WidgetMessage => ({ id, author: 'customer', body, at, state }),
      );
      return [...server, ...local];
    },
    add(body, at) {
      const id = `${LOCAL_ID}${++locals}`;
      const message: OwnMessage = { id, body, at, state: 'sending', attempt: null, lost: null };
      own.push(message);
      return message;
    },
    failed: (id) => own.find((o) => o.id === id && o.state === 'failed'),
    again(message) {
      message.state = 'sending';
      message.attempt = null;
    },
    begin(message) {
      message.attempt = { session, tick: ++tick };
    },
    answered(message, id) {
      message.id = id;
      message.state = 'sent';
      ownIds.add(id);
      // One that went to a session since replaced is in no list any more, as in `forget`.
      const gone = message.attempt !== null && message.attempt.session < reachable;
      if (gone || listed.has(id)) own = own.filter((o) => o !== message);
      match();
    },
    fail(message, answerLost) {
      message.state = 'failed';
      if (answerLost && !(message.lost && message.lost.session >= reachable)) {
        message.lost = message.attempt;
      }
      match();
    },
    remove(message) {
      own = own.filter((o) => o !== message);
    },
    take(items, more) {
      if (doubtful && !(items.length === 0 && more)) decide(items);
      let news = false;
      for (const item of items) {
        if (listed.has(item.id)) continue;
        news = true;
        listed.set(item.id, { item, time: Date.parse(item.at), tick: ++tick, matched: false });
      }
      own = own.filter((o) => !listed.has(o.id));
      match();
      return news;
    },
    show() {
      shown = tick;
    },
    unread: () => [...listed.values()].some((e) => e.tick > shown && e.item.author !== 'customer'),
    forget() {
      doubtful = false;
      reachable = ++session;
      listed.clear();
      own = own.filter((o) => o.state !== 'sent');
    },
    doubt() {
      doubtful = true;
      session++;
    },
  };
}
