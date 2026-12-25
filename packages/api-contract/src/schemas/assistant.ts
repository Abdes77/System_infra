// A turn of the assistant (docs/design/part-46.md; track TAS1): what the browser sends and what
// every call for the turn answers. Shapes and limits only: whether a text is `empty`, what the
// typed ranges permit and whether a "yes" counts is decided by the server.
import { z } from 'zod';
import { answerPartSchema } from './ai.ts';

/** The most characters (UTF-16 units) of the text of a turn. */
export const TURN_TEXT_MAX = 8000;
/** The most files of a turn. */
export const TURN_FILES_MAX = 5;
/** The most typed ranges of a turn. */
export const TYPED_PARTS_MAX = 200;
/** The most characters of the statement that asks for a "yes". */
export const STATEMENT_MAX = 400;
/** Where a turn stands; every state but `working` is final. */
export const TURN_STATES = ['working', 'done', 'stopped', 'cancelled', 'failed'] as const;
/** Why a turn is refused before it starts: the codes of a `VALIDATION` issue. */
export const TURN_REFUSALS = [
  'feature_off',
  'assistant_off',
  'support_session',
  'preview',
  'conversation_closed',
  'conversation_full',
  'user_day',
  'tenant_day',
  'empty',
] as const;

const seqSchema = z.number().int().min(0);
const offsetSchema = z.number().int().min(0).max(TURN_TEXT_MAX);

export const assistantSendSchema = z.strictObject({
  /** The caller's id of this turn; sending it again answers the same turn. */
  turnId: z.uuid(),
  /** Null starts a new conversation. */
  conversationId: z.uuid().nullable(),
  /**
   * May be empty: the server decides whether the turn is `empty`. `max` counts code points, so the
   * units are counted too: `typed` can then name every place of the text.
   */
  text: z
    .string()
    .max(TURN_TEXT_MAX)
    .refine((text) => text.length <= TURN_TEXT_MAX, { message: 'too_long' }),
  files: z.array(z.uuid()).max(TURN_FILES_MAX).optional(),
  /**
   * The parts of `text` the person typed, in UTF-16 units as `slice` counts them. Reversed,
   * touching or overlapping ranges, or ones past the end of the text, are no error of the request:
   * the server's reading makes "no permit" of them.
   */
  typed: z
    .array(z.strictObject({ from: offsetSchema, to: offsetSchema }))
    .max(TYPED_PARTS_MAX)
    .optional(),
  /** What the person had open. */
  place: z
    .strictObject({
      pageId: z.uuid().optional(),
      typeId: z.uuid().optional(),
      recordId: z.uuid().optional(),
    })
    .optional(),
  /**
   * The `seq` of the last answer the browser showed. Without it, or with another one, a "yes" in
   * words confirms nothing.
   */
  lastSeq: seqSchema.optional(),
  /**
   * There when any part of the text came from the microphone. `heardSeq` is the `seq` of the answer
   * whose `statement` was played to its end, else null; a spoken "yes" counts only when it equals
   * `lastSeq`.
   */
  spoken: z.strictObject({ heardSeq: seqSchema.nullable() }).optional(),
});
export type AssistantSend = z.infer<typeof assistantSendSchema>;

/** The input of every later call for a turn. */
export const assistantTurnIdSchema = z.strictObject({ turnId: z.uuid() });

export const assistantTurnSchema = z.object({
  turnId: z.uuid(),
  conversationId: z.uuid().nullable(),
  state: z.enum(TURN_STATES),
  /**
   * Why the turn ended as it did. Of a `working` one only `declined`: the first model declined and
   * the fallback goes on.
   */
  code: z.string().optional(),
  /** What was done so far: catalog keys, never data. */
  progress: z.array(z.object({ key: z.string(), typeId: z.string().optional() })),
  /**
   * Only while another call holds the turn, three other turns of the user are being worked on, or
   * the provider or the database is busy: wait that long, and do not count the try.
   */
  retryAfterMs: z.number().int().positive().optional(),
  /** The answer, once there is one. */
  message: z
    .object({
      seq: z.number().int(),
      parts: z.array(answerPartSchema),
      stopped: z.enum(['done', 'step_limit', 'declined']),
      createdAt: z.string(),
    })
    .optional(),
  /** What a "yes" would confirm. */
  statement: z.string().max(STATEMENT_MAX).optional(),
});
export type AssistantTurn = z.infer<typeof assistantTurnSchema>;
export type TurnState = (typeof TURN_STATES)[number];
export type TurnRefusal = (typeof TURN_REFUSALS)[number];
