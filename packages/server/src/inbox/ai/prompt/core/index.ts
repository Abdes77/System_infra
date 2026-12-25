// The versions of the core system prompt (TINB3S04, QINB.43). Ported from the owner's
// Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/ai/src/prompt/core/index.ts`, owner's own code). Unchanged but for the header.
import { REPLY_V1_CANARY, REPLY_V1_TEXT } from './reply-v1.ts';

/**
 * The versions of the core system prompt. A version, once released, keeps its text; the turn
 * uses `CURRENT_REPLY_PROMPT`, and a conversation that started under an older version simply
 * continues under the new one (history is replayed as plain text).
 */
export interface CorePrompt {
  readonly version: string;
  readonly text: string;
  /** A marker inside `text` that must never appear in a reply. */
  readonly canary: string;
}

export const REPLY_PROMPTS = {
  'reply-v1': { version: 'reply-v1', text: REPLY_V1_TEXT, canary: REPLY_V1_CANARY },
} as const satisfies Record<string, CorePrompt>;

export const CURRENT_REPLY_PROMPT: CorePrompt = REPLY_PROMPTS['reply-v1'];

/**
 * Version of everything the turn renders from code around the core prompt: the playbook and
 * business sections, the history, the turn context, the tools. Raise it whenever that rendering
 * changes (the fingerprint test in `render.test.ts` says when).
 */
export const RENDER_VERSION = 3;

/** The code-level version of the prompt, the same for every tenant: "reply-v1.r3". */
export const PROMPT_VERSION = `${CURRENT_REPLY_PROMPT.version}.r${RENDER_VERSION}`;
