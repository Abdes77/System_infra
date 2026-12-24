// Adding a WhatsApp, Messenger or Instagram channel takes two calls: the connection, which holds
// the ids and the token, then the channel that names it. This state machine holds what the first
// call left behind, so that a retry changes that connection and never makes a second one, and a
// cancel removes it. A connection that was chosen, not made here, is never removed. It draws
// nothing and keeps no token: the calls are passed in.

export type MetaKind = 'whatsapp' | 'messenger' | 'instagram';

export const CONNECTOR_OF = {
  whatsapp: 'whatsapp_cloud',
  messenger: 'meta_messaging',
  instagram: 'meta_messaging',
} as const satisfies Record<MetaKind, string>;

/** The name of the connector's one secret. */
export const TOKEN_OF = {
  whatsapp: 'accessToken',
  messenger: 'pageAccessToken',
  instagram: 'pageAccessToken',
} as const satisfies Record<MetaKind, string>;

export const ACCOUNT_OF = {
  whatsapp: 'phoneNumberId',
  messenger: 'pageId',
  instagram: 'instagramAccountId',
} as const satisfies Record<MetaKind, string>;

export interface MetaValues {
  name: string;
  /** The id of the existing connection to use; empty for a new one. */
  chosen: string;
  phoneNumberId: string;
  businessAccountId: string;
  pageId: string;
  instagramAccountId: string;
  token: string;
}

export const NO_VALUES: MetaValues = {
  name: '',
  chosen: '',
  phoneNumberId: '',
  businessAccountId: '',
  pageId: '',
  instagramAccountId: '',
  token: '',
};

type Id = Exclude<keyof MetaValues, 'name' | 'chosen' | 'token'>;

/** The ids the form of a kind asks for, and whether each is needed. */
export function idFields(kind: MetaKind, chosen: boolean): { name: Id; required: boolean }[] {
  const need = (name: Id) => ({ name, required: true });
  if (kind === 'whatsapp') return [need('phoneNumberId'), need('businessAccountId')];
  if (kind === 'instagram') return [need('pageId'), need('instagramAccountId')];
  // A chosen connection keeps its Instagram id: only the Page is asked.
  return chosen
    ? [need('pageId')]
    : [need('pageId'), { name: 'instagramAccountId', required: false }];
}

/** The connection's whole settings, as typed. */
export function settingsFor(kind: MetaKind, values: MetaValues): Record<string, string> {
  return Object.fromEntries(
    idFields(kind, false)
      .map(({ name }) => [name, values[name].trim()] as const)
      .filter(([, value]) => value !== ''),
  );
}

const GRAPH_ID = /^\d{1,30}$/;

/**
 * The ids of a chosen connection that adding would replace, for every channel that uses it, and
 * that stay replaced when the account is then refused. `locked`: the ids that stand for a channel
 * and stay as they are. None while the form itself refuses to send.
 */
export function replacedIds(
  kind: MetaKind,
  values: MetaValues,
  locked: Partial<Record<Id, string>>,
): Id[] {
  if (kind !== 'instagram' || values.chosen === '') return [];
  try {
    check(kind, values, false);
  } catch {
    return [];
  }
  return idFields(kind, true)
    .map(({ name }) => name)
    .filter((name) => locked[name] === undefined);
}

/** What is wrong before anything is sent, shaped like the server's refusal. */
function check(kind: MetaKind, values: MetaValues, newConnection: boolean): void {
  const issues: { path: string; code: string }[] = [];
  for (const { name, required } of idFields(kind, values.chosen !== '')) {
    const value = values[name].trim();
    if (value === '' && !required) continue;
    if (GRAPH_ID.test(value)) continue;
    const account = values.chosen !== '' && kind === 'messenger';
    issues.push({ path: account ? 'externalId' : `settings.${name}`, code: 'invalid_setting' });
  }
  if (newConnection && values.token.trim() === '') {
    issues.push({ path: `secrets.${TOKEN_OF[kind]}`, code: 'secret_required' });
  }
  if (issues.length > 0) {
    throw Object.assign(new Error('not sent'), { code: 'VALIDATION', data: { issues } });
  }
}

interface Row {
  id: string;
  name: string;
  version: number;
}

interface NewChannel {
  kind: MetaKind;
  name: string;
  externalId: string;
  connectionId: string;
}

export interface MetaCalls {
  create(input: {
    id: string;
    key: string;
    name: string;
    connector: string;
    settings: Record<string, string>;
    secrets: Record<string, string>;
  }): Promise<{ version: number }>;
  update(input: {
    id: string;
    expectedVersion: number;
    name?: string;
    settings?: Record<string, string>;
    secrets?: Record<string, string>;
  }): Promise<{ version: number }>;
  remove(input: { id: string }): Promise<unknown>;
  connections(): Promise<{ items: Row[] }>;
  channels(): Promise<{
    items: { kind: string; externalId: string; connectionId: string | null }[];
  }>;
  addChannel(input: NewChannel): Promise<unknown>;
}

export interface Held {
  id: string;
  name: string;
  /** Null when the answer of its creation was lost and it could not be looked up. */
  version: number | null;
  /** Made by this form: removed on cancel. */
  made: boolean;
}

const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null)?.code;

const issueCodes = (error: unknown): unknown[] =>
  ((error as { data?: { issues?: { code?: unknown }[] } } | null)?.data?.issues ?? []).map(
    (i) => i.code,
  );

/**
 * Codes that do not say whether the change was done. The gateway's own answers (a call that ran
 * into its time limit) are among them: the client gives those the name of their HTTP status.
 */
const UNSURE: ReadonlySet<unknown> = new Set([
  'CONFLICT',
  'TIMEOUT',
  'INTERNAL_SERVER_ERROR',
  'BAD_GATEWAY',
  'SERVICE_UNAVAILABLE',
  'GATEWAY_TIMEOUT',
]);

/** Whether the change may have happened although an error came back. */
const unsure = (error: unknown): boolean => {
  const code = codeOf(error);
  const status = (error as { status?: unknown } | null)?.status;
  return (
    typeof code !== 'string' || UNSURE.has(code) || (typeof status === 'number' && status >= 500)
  );
};

/** A connection's key: made from the kind and a random end, never asked for. */
export function newKey(kind: MetaKind): string {
  const end = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => (b % 36).toString(36));
  return `${kind}_${end.join('')}`;
}

export function metaFlow(calls: MetaCalls, newId: () => string) {
  let held: Held | null = null;
  let done = false;
  /** The channel whose answer was lost while the list could not be read: it may exist. */
  let maybe: NewChannel | null = null;
  /** The id of a lost first call the list did not show: tried again, so a late one is no second. */
  let tried: string | null = null;
  let running: Promise<unknown> = Promise.resolve();
  let cancelling: Promise<{ left: string | null }> | null = null;

  const find = async (id: string) => (await calls.connections()).items.find((c) => c.id === id);
  const isThere = async (channel: NewChannel) =>
    (await calls.channels()).items.some(
      (c) =>
        c.connectionId === channel.connectionId &&
        c.kind === channel.kind &&
        c.externalId === channel.externalId,
    );

  async function make(kind: MetaKind, values: MetaValues): Promise<Held> {
    const again = tried !== null;
    const id = tried ?? newId();
    const name = values.name.trim();
    const create = () =>
      calls.create({
        id,
        key: newKey(kind),
        name,
        connector: CONNECTOR_OF[kind],
        settings: settingsFor(kind, values),
        secrets: { [TOKEN_OF[kind]]: values.token.trim() },
      });
    try {
      // A key that is taken is replaced once, by itself.
      const made = await create().catch((error) => {
        if (issueCodes(error).includes('key_taken')) return create();
        throw error;
      });
      return { id, name, version: made.version, made: true };
    } catch (error) {
      if (!unsure(error)) throw error;
      let found: Row | undefined;
      try {
        found = await find(id);
      } catch {
        held = { id, name, version: null, made: true };
        throw error;
      }
      if (!found) {
        tried = id;
        throw error;
      }
      const there = { id, name: found.name, version: found.version, made: true };
      if (!again) return there;
      // The lost call before this one may be what made it: then it holds what was typed then.
      held = there;
      await change(there, all(kind, values));
      return held;
    }
  }

  /** What an update of the connection made here sends: the token only when it was typed. */
  function all(kind: MetaKind, values: MetaValues) {
    const token = values.token.trim();
    return {
      name: values.name.trim(),
      settings: settingsFor(kind, values),
      ...(token === '' ? {} : { secrets: { [TOKEN_OF[kind]]: token } }),
    };
  }

  async function change(
    of: Held & { version: number },
    to: { name?: string; settings?: Record<string, string>; secrets?: Record<string, string> },
  ): Promise<void> {
    try {
      const { version } = await calls.update({ id: of.id, expectedVersion: of.version, ...to });
      held = { ...of, version, name: to.name ?? of.name };
    } catch (error) {
      if (codeOf(error) === 'NOT_FOUND') held = null;
      else if (unsure(error)) {
        // The next try names the version the connection has now.
        const found = await find(of.id).catch(() => undefined);
        if (found) held = { ...of, version: found.version };
      }
      throw error;
    }
  }

  async function run(kind: MetaKind, values: MetaValues, chosen: Row | undefined) {
    const existing = !held?.made && values.chosen !== '';
    // A chosen connection that was tried and then left for a new one is not this form's to change.
    if (!existing && held?.made === false) held = null;
    check(kind, values, !existing && held === null);
    if (maybe !== null) {
      // The channel of the try before may be there: adding it again would be refused as taken.
      if (await isThere(maybe)) {
        done = true;
        return;
      }
      maybe = null;
    }
    if (existing) {
      const row = held?.id === values.chosen ? held : chosen;
      if (!row || row.version === null) {
        throw Object.assign(new Error('gone'), { code: 'NOT_FOUND' });
      }
      held = { id: row.id, name: row.name, version: row.version, made: false };
      // An Instagram id may be new to a Page's connection: both ids, the whole settings.
      if (kind === 'instagram') {
        await change({ ...held, version: row.version }, { settings: settingsFor(kind, values) });
      }
    } else {
      if (held !== null && held.version === null) {
        const found = await find(held.id);
        if (!found) tried = held.id;
        held = found ? { ...held, version: found.version } : null;
        if (held === null) check(kind, values, true);
      }
      if (held === null) held = await make(kind, values);
      else await change(held as Held & { version: number }, all(kind, values));
    }
    // Cancelled meanwhile: no channel is added, and the connection made is removed.
    if (cancelling) return;
    const channel: NewChannel = {
      kind,
      name: values.name.trim(),
      externalId: values[ACCOUNT_OF[kind]].trim(),
      connectionId: (held as Held).id,
    };
    try {
      await calls.addChannel(channel);
    } catch (error) {
      if (!unsure(error)) throw error;
      let there: boolean;
      try {
        there = await isThere(channel);
      } catch {
        maybe = channel;
        throw error;
      }
      if (!there) throw error;
    }
    done = true;
  }

  async function giveUp(): Promise<{ left: string | null }> {
    await running.catch(() => {});
    if (done || !held?.made) return { left: null };
    const { id, name } = held;
    try {
      if (maybe !== null && (await calls.channels()).items.some((c) => c.connectionId === id)) {
        return { left: null };
      }
      await calls.remove({ id });
    } catch (error) {
      if (codeOf(error) !== 'NOT_FOUND') return { left: name };
    }
    held = null;
    return { left: null };
  }

  return {
    held: (): Held | null => held,
    /** `chosen` is the row of the connection `values.chosen` names, as the list has it now. */
    submit(kind: MetaKind, values: MetaValues, chosen?: Row): Promise<void> {
      // Given up: nothing is made while the removal is on its way.
      if (cancelling) return cancelling.then(() => {});
      const next = run(kind, values, chosen);
      running = next;
      return next;
    },
    /** Gives the attempt up, once: `left` names a connection that could not be removed. */
    cancel(): Promise<{ left: string | null }> {
      cancelling ??= giveUp();
      return cancelling;
    },
  };
}
