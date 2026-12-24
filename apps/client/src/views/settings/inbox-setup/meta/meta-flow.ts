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
  addChannel(input: {
    kind: MetaKind;
    name: string;
    externalId: string;
    connectionId: string;
  }): Promise<unknown>;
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

/** Whether the change may have happened although an error came back. */
const unsure = (error: unknown): boolean => {
  const code = codeOf(error);
  return typeof code !== 'string' || code === 'INTERNAL_SERVER_ERROR' || code === 'CONFLICT';
};

/** A connection's key: made from the kind and a random end, never asked for. */
export function newKey(kind: MetaKind): string {
  const end = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => (b % 36).toString(36));
  return `${kind}_${end.join('')}`;
}

export function metaFlow(calls: MetaCalls, newId: () => string) {
  let held: Held | null = null;
  let done = false;
  /** A channel may name the connection: its answer was lost and the list could not be read. */
  let maybeUsed = false;
  let running: Promise<unknown> = Promise.resolve();
  let cancelling: Promise<{ left: string | null }> | null = null;

  const find = async (id: string) => (await calls.connections()).items.find((c) => c.id === id);

  async function make(kind: MetaKind, values: MetaValues): Promise<Held> {
    const id = newId();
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
      if (!found) throw error;
      return { id, name: found.name, version: found.version, made: true };
    }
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
    const name = values.name.trim();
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
        held = found ? { ...held, version: found.version } : null;
        if (held === null) check(kind, values, true);
      }
      if (held === null) held = await make(kind, values);
      else {
        const token = values.token.trim();
        await change(held as Held & { version: number }, {
          name,
          settings: settingsFor(kind, values),
          ...(token === '' ? {} : { secrets: { [TOKEN_OF[kind]]: token } }),
        });
      }
    }
    const channel = {
      kind,
      name,
      externalId: values[ACCOUNT_OF[kind]].trim(),
      connectionId: (held as Held).id,
    };
    try {
      await calls.addChannel(channel);
    } catch (error) {
      if (!unsure(error)) throw error;
      try {
        const { items } = await calls.channels();
        const there = items.some(
          (c) =>
            c.connectionId === channel.connectionId &&
            c.kind === kind &&
            c.externalId === channel.externalId,
        );
        if (!there) throw error;
      } catch (reading) {
        if (reading !== error) maybeUsed = true;
        throw error;
      }
    }
    done = true;
  }

  async function giveUp(): Promise<{ left: string | null }> {
    await running.catch(() => {});
    if (done || !held?.made) return { left: null };
    const { id, name } = held;
    try {
      if (maybeUsed && (await calls.channels()).items.some((c) => c.connectionId === id)) {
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
