// Who reads the business's facts (Q45.504): a closed list. Who asks decides what is given, and
// that is written in code, so no request, setting or row can add a reader or change one.
//
// A reader is an object of this file, not a shape: `assertKnowledgeReader` checks by identity.
// There is no function that finds a reader by a key, so nobody can take one from data: a caller
// imports the constant it is.
//
// `searchReader` is for a person's screen; what it gives never enters a prompt. An assistant that
// answers with facts uses `assistantReader`, also when its action is called like the procedure.
// An automation that turns files marked internal into facts registers a reader of its own
// (`members`, `toModel: true`): `extractReader` is for public pages only.
import { UnknownKnowledgeReaderError } from './errors.ts';

export interface KnowledgeReader {
  key: string;
  /** Who gets to see what is made of the facts: anyone, or members of the workspace only. */
  speaksTo: 'public' | 'members';
  /** True when the facts are sent to an AI provider. */
  toModel: boolean;
}

const KEY = /^[a-z][a-z_]{0,31}$/;
const readers = new Set<KnowledgeReader>();
const keys = new Set<string>();
let closed = false;

/**
 * Adds a reader to the list: a frozen copy of the three fields. Only this file can, while it
 * loads: the list is closed at its end and a later call throws. Exported for the type of the
 * contract; another track adds its reader as one line below.
 */
export function defineKnowledgeReader(r: KnowledgeReader): KnowledgeReader {
  if (closed) throw new Error('the list of knowledge readers is closed');
  const { key, speaksTo, toModel } = r;
  if (typeof key !== 'string' || !KEY.test(key)) throw new Error('knowledge reader: invalid key');
  if (keys.has(key)) throw new Error('knowledge reader: the key is taken');
  if (speaksTo !== 'public' && speaksTo !== 'members') {
    throw new Error('knowledge reader: invalid speaksTo');
  }
  if (typeof toModel !== 'boolean') throw new Error('knowledge reader: invalid toModel');
  const reader = Object.freeze({ key, speaksTo, toModel });
  readers.add(reader);
  keys.add(key);
  return reader;
}

/** The automation that builds a site. */
export const websiteReader = defineKnowledgeReader({
  key: 'website',
  speaksTo: 'public',
  toModel: true,
});
/** Replies to leads; also `coreFacts`, `retrieveKnowledge`, `lookUpFactsTool`. */
export const replyReader = defineKnowledgeReader({
  key: 'reply',
  speaksTo: 'public',
  toModel: true,
});
/** Advertising. */
export const advertisingReader = defineKnowledgeReader({
  key: 'advertising',
  speaksTo: 'public',
  toModel: true,
});
/** Letters of lead finding. */
export const finderReader = defineKnowledgeReader({
  key: 'finder',
  speaksTo: 'public',
  toModel: true,
});
/** The assistant of a signed-in member. */
export const assistantReader = defineKnowledgeReader({
  key: 'assistant',
  speaksTo: 'members',
  toModel: true,
});
/** `knowledge.search`, whose answer a person reads on a screen. Never for a prompt. */
export const searchReader = defineKnowledgeReader({
  key: 'search',
  speaksTo: 'members',
  toModel: false,
});
/** Turning public pages into facts (what it makes is public). */
export const extractReader = defineKnowledgeReader({
  key: 'extract',
  speaksTo: 'public',
  toModel: true,
});

closed = true;

/** Every reader there is. */
export const KNOWLEDGE_READERS: readonly KnowledgeReader[] = Object.freeze([...readers]);

/** Throws `UnknownKnowledgeReaderError` unless this very object is in the list. */
export function assertKnowledgeReader(reader: unknown): asserts reader is KnowledgeReader {
  if (!readers.has(reader as KnowledgeReader)) throw new UnknownKnowledgeReaderError();
}
