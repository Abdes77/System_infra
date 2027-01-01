// How the assistant may use a procedure of the client API (docs/design/part-46.md D2, D4 and 4.1):
// one row per procedure, one file per contract group beside this one. The class says what happens,
// whatever a model says: `read` runs; `write` saves something that can be seen and changed back,
// and runs unasked only with a permit; `always` is asked every time; `never` is not offered.
// Files of this folder import types and pure helpers only, so the check `assistant-actions` loads
// them without a server.
import type { Grounds } from '../../ai/grounds.ts';
import type { TenantContext } from '../../middleware/context.ts';

export type { Grounds };

export type CardValue =
  | string
  | number
  | boolean
  | null
  | { amount: number; currency: string }
  | string[];
/**
 * One line of the card that asks: a field's label map or a catalog key, the value, the old one.
 * Whatever has a name (a record, a person, an option) stands in `value` and `old` by that name, in
 * the caller's language, whatever `type` says.
 */
export type CardRow = {
  /** For what the configuration names, and for a member of the input the contract does not know. */
  label?: Record<string, string>;
  /** `assistant:card.<name>`. */
  labelKey?: string;
  /** The field type of the value, so that a screen can format it. */
  type?: string;
  value: CardValue;
  /** The value the caller reads now. */
  old?: CardValue;
};

/** What the id in a member of an input names (`../names.ts` reads its name). */
export type IdKind =
  | 'type'
  | 'field'
  /** A record of the type in `typeId` beside the id. */
  | 'record'
  | 'person'
  /** A person by name and email, for who manages the members. */
  | 'member'
  | 'role'
  | 'invitation'
  | 'unit'
  | 'group'
  | 'connection'
  | 'sender'
  | 'channel'
  | 'conversation'
  | 'lead'
  /** An open suggestion that two leads are one person: called by both. */
  | 'suggestion'
  | 'message'
  | 'comment'
  /** A text whose mentions `@[<user id>]` are shown by name. */
  | 'mentions'
  | 'fact'
  | 'source'
  /** A picture of the knowledge base: it has no name, so a card with one is hidden. */
  | 'picture'
  | 'entity'
  | 'registration'
  /** An invoice or a credit note, a draft too. */
  | 'invoice'
  /** A payment of an invoice. */
  | 'payment'
  | 'notification'
  | 'device'
  | 'portalUser'
  | 'page'
  /** The record a print template (`pageId` beside the id) is for. */
  | 'printed'
  | 'output'
  | 'import'
  | 'importSchedule'
  | 'dataSource'
  /** The number counter with this scope of the field in `fieldId` beside it. */
  | 'counter'
  | 'file'
  /** A website of the company, and a version of the one in `siteId` beside the id. */
  | 'site'
  | 'siteVersion'
  /** What a stranger sent to a website. */
  | 'siteEntry'
  | 'slot'
  | 'booking'
  | 'workflow'
  /** A workflow the caller starts with a button, and the record it starts on. */
  | 'button'
  | 'buttonRecord'
  | 'run'
  | 'webhook'
  /** An address outside the workspace that its events are sent to, and one event sent there. */
  | 'endpoint'
  | 'delivery'
  | 'approval'
  /** An object of the open draft, or a person or connection one refers to. */
  | 'draft'
  /** A screen the caller shared. */
  | 'share'
  /** A page the caller made for themselves. */
  | 'ownPage'
  /** An id in the blocks of a screen: only `CardTools.screen` names it, so a card without is hidden. */
  | 'block'
  /** What a filter on the type in `typeId` compares: a field, a record, a person, a unit. */
  | 'filter';

/** The members that hold ids. `roleIds` is each id of the list; `ops.**` every id below `ops`. */
export type IdMembers = Readonly<Record<string, IdKind>>;

/** A record type as the caller sees it: named, without the fields hidden from them. */
export interface CardType {
  id: string;
  name: Record<string, string>;
  fields: {
    id: string;
    type: string;
    name: Record<string, string>;
    options?: { id: string; label: Record<string, string> }[];
    targetTypeId?: string;
    /** Set for a text the store numbers itself: a value sent for it is dropped. */
    autoNumber?: unknown;
    /**
     * Set for a field the system alone fills (a computed one, or a column of a document such as its
     * status or its total): a value sent for it is dropped.
     */
    filled?: true;
  }[];
}

/**
 * What a row's own `card` reads names with, always with the caller's rights and at the moment of
 * the call. What cannot be read ends the card: it is `hidden`, and the function need not look.
 */
export interface CardTools {
  /** The type; ends the card for one the caller may not read. */
  type(id: unknown): CardType;
  /** The values of a record by field id, without hidden ones; ends the card without the record. */
  values(typeId: string, id: unknown): Promise<Record<string, unknown>>;
  /** The name of an id; `beside` holds the members next to it. Without a name: `otherwise`, or the end. */
  name(
    kind: IdKind,
    id: unknown,
    beside?: Record<string, unknown>,
    otherwise?: string,
  ): Promise<string>;
  /**
   * The rows of a module setting: its label, the value now and the value after `change`, or after a
   * reset without one. Ends the card for a caller who may not read the module's settings, for a
   * setting no workspace changes and for a value it does not take.
   */
  setting(module: unknown, key: unknown, change?: { value: unknown }): Promise<CardRow[]>;
  /** The last day the books of a legal entity are locked to for an area by its own lock, or null. */
  lockedThrough(legalEntityId: unknown, area: unknown): Promise<string | null>;
  /**
   * The rows of a screen as the caller would keep it: every setting, each id by its name. Ends the
   * card for a screen the caller may not draw as it is.
   */
  screen(input: unknown): Promise<CardRow[]>;
  /** The text of a language map in the caller's language. */
  text(map: Record<string, string>): string;
  /** A text of the server's catalog, `assistant.card.<key>`, in the caller's language. */
  own(key: string): string;
  /** Ends the card. */
  hide(): never;
}

/** What the user's own words or file allow to be saved without asking, change by change. */
export type Permit = {
  source: 'words' | 'file';
  changes: {
    kind: 'create' | 'update';
    typeId: string;
    recordId?: string;
    values: { fieldId: string; value: unknown }[];
    used: boolean;
  }[];
};

export type ActionClass = 'read' | 'write' | 'always' | 'never';
/**
 * The rows of an action's card and the members of the input they show (`values`, `rules.weekly`);
 * `hidden` when the user may not see them. `cardOf` adds a row for every member not in `used`.
 */
export type CardOf = (
  ctx: TenantContext,
  input: unknown,
  tools: CardTools,
) => Promise<{ rows: CardRow[]; used: string[] } | 'hidden'>;
/**
 * A row for a member whose null means the most, not nothing (every role, every record, no limit):
 * `nulls` holds the members and the key of the word for it below `assistant.card`.
 */
export const nullMeans =
  (nulls: Readonly<Record<string, { label: string; word: string }>>): CardOf =>
  async (_ctx, input, tools) => {
    const rows: CardRow[] = [];
    const used: string[] = [];
    for (const [member, { label, word }] of Object.entries(nulls)) {
      if ((input as Record<string, unknown>)[member] !== null) continue;
      rows.push({ labelKey: `assistant:card.${label}`, value: tools.own(word) });
      used.push(member);
    }
    return { rows, used };
  };
/** The index of the permit's change that covers this call, or null. */
export type CoversOf = (permit: Permit | null, input: unknown) => number | null;

export type ActionRule =
  | {
      class: 'read';
      /** One English line for a model: what it does and when to use it; at most 160 characters. */
      about: string;
      /** Synonyms, for finding the action. */
      words?: string[];
      /**
       * The records the output holds. `none`: it can hold no record id and no record's value.
       * `overflow`: it holds values, or an id, of records it does not name with their type; a
       * function answers it for one output of that kind. `told` holds the records the handler told
       * (`RequestContext.tellRecords`); it is absent when it told nothing.
       */
      grounds:
        | 'none'
        | 'overflow'
        | ((output: unknown, input: unknown, told?: Grounds) => Grounds | 'overflow');
    }
  | {
      class: 'write' | 'always';
      about: string;
      /**
       * `command`: the input has a `commandId`, and the same one again returns the first result;
       * `safe`: running it twice gives the same state; `once`: neither.
       */
      repeat: 'command' | 'safe' | 'once';
      words?: string[];
      /**
       * The members that the contract takes a call without and a proposal must hold, each with where
       * a model gets its value.
       */
      needs?: Readonly<Record<string, string>>;
      /** What the ids of the input name; an id that is not told here hides the card. */
      ids?: IdMembers;
      card?: CardOf;
      /** Without it the action never runs unasked. */
      covers?: CoversOf;
    }
  | {
      class: 'never';
      /** One line: why the assistant does not offer it. */
      why: string;
      /** The page of the client's router where the user does it, when there is one. */
      page?: string;
    };
