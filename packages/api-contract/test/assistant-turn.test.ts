// TAS1S02b: the shapes of a turn, each limit at its edge, and what `schemas/ai.ts` gained for it.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { schemas } from '../src/index.ts';

const {
  answerPartSchema,
  assistantSendSchema,
  assistantTurnIdSchema,
  assistantTurnSchema,
  PROPOSAL_STATES,
} = schemas;

const id = '0190a2c4-0000-7000-8000-000000000001';
const other = '0190a2c4-0000-7000-8000-000000000002';
const send = { turnId: id, conversationId: null, text: 'Hello' };
const turn = { turnId: id, conversationId: null, state: 'working', progress: [] };
const message = {
  seq: 2,
  parts: [{ kind: 'text', text: 'Hi' }],
  stopped: 'done',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const sends = (more: object) => assistantSendSchema.safeParse({ ...send, ...more }).success;
const answers = (more: object) => assistantTurnSchema.safeParse({ ...turn, ...more }).success;
const list = <T>(count: number, item: T): T[] => Array.from({ length: count }, () => item);

describe('assistantSendSchema', () => {
  it('takes the smallest and the fullest turn as they are', () => {
    expect(assistantSendSchema.parse(send)).toEqual(send);
    const full = {
      turnId: id,
      conversationId: other,
      text: 'Hello',
      files: [other],
      typed: [{ from: 0, to: 5 }],
      place: { pageId: other, typeId: other, recordId: other },
      lastSeq: 0,
      spoken: { heardSeq: 0 },
    };
    expect(assistantSendSchema.parse(full)).toEqual(full);
    expect(sends({ place: {} })).toBe(true);
  });

  it('needs its three members, and ids that are ids', () => {
    for (const member of ['turnId', 'conversationId', 'text']) {
      expect(sends({ [member]: undefined }), member).toBe(false);
    }
    expect(sends({ turnId: 'one' })).toBe(false);
    expect(sends({ conversationId: 'one' })).toBe(false);
    expect(sends({ files: ['one'] })).toBe(false);
    for (const member of ['pageId', 'typeId', 'recordId']) {
      expect(sends({ place: { [member]: 'one' } }), member).toBe(false);
    }
  });

  it('takes 0 to 8,000 characters', () => {
    expect(sends({ text: '' })).toBe(true);
    expect(sends({ text: 'a'.repeat(8000) })).toBe(true);
    expect(sends({ text: 'a'.repeat(8001) })).toBe(false);
    // Counted in UTF-16 units: a character outside the basic plane is two.
    expect(sends({ text: '\u{1F600}'.repeat(4000) })).toBe(true);
    expect(sends({ text: '\u{1F600}'.repeat(4001) })).toBe(false);
  });

  it('takes at most 5 files and 200 typed ranges', () => {
    expect(sends({ files: list(5, id) })).toBe(true);
    expect(sends({ files: list(6, id) })).toBe(false);
    expect(sends({ typed: list(200, { from: 0, to: 1 }) })).toBe(true);
    expect(sends({ typed: list(201, { from: 0, to: 1 }) })).toBe(false);
  });

  it('takes any whole numbers from 0 to 8,000 as a range', () => {
    const passing = {
      reversed: [{ from: 5, to: 2 }],
      touching: [
        { from: 0, to: 2 },
        { from: 2, to: 4 },
      ],
      overlapping: [
        { from: 0, to: 4 },
        { from: 1, to: 5 },
      ],
      empty: [{ from: 3, to: 3 }],
      'past the end': [{ from: 0, to: 8000 }],
    };
    for (const [name, typed] of Object.entries(passing)) expect(sends({ typed }), name).toBe(true);
    for (const wrong of [-1, 1.5, 8001, '1', null]) {
      expect(sends({ typed: [{ from: wrong, to: 5 }] }), `from ${wrong}`).toBe(false);
      expect(sends({ typed: [{ from: 0, to: wrong }] }), `to ${wrong}`).toBe(false);
    }
    expect(sends({ typed: [{ from: 0 }] })).toBe(false);
  });

  it('takes `spoken` with a number or null, never without its member', () => {
    expect(sends({ spoken: { heardSeq: 4 } })).toBe(true);
    expect(sends({ spoken: { heardSeq: null } })).toBe(true);
    expect(sends({ spoken: {} })).toBe(false);
    expect(sends({ spoken: null })).toBe(false);
    for (const wrong of [-1, 1.5]) {
      expect(sends({ spoken: { heardSeq: wrong } }), `heardSeq ${wrong}`).toBe(false);
      expect(sends({ lastSeq: wrong }), `lastSeq ${wrong}`).toBe(false);
    }
    expect(sends({ lastSeq: null })).toBe(false);
  });

  it('refuses an unknown member, at every level', () => {
    expect(sends({ confirmed: true })).toBe(false);
    expect(sends({ typed: [{ from: 0, to: 1, kind: 'typed' }] })).toBe(false);
    expect(sends({ place: { url: '/' } })).toBe(false);
    expect(sends({ spoken: { heardSeq: 1, text: 'yes' } })).toBe(false);
  });
});

describe('assistantTurnIdSchema', () => {
  it('takes the id of a turn and nothing else', () => {
    expect(assistantTurnIdSchema.parse({ turnId: id })).toEqual({ turnId: id });
    for (const wrong of [{}, { turnId: 'one' }, { turnId: id, text: 'Hello' }]) {
      expect(assistantTurnIdSchema.safeParse(wrong).success).toBe(false);
    }
  });
});

describe('assistantTurnSchema', () => {
  it('takes a turn that is being worked on and one that is done', () => {
    expect(assistantTurnSchema.parse(turn)).toEqual(turn);
    const done = {
      ...turn,
      conversationId: other,
      state: 'done',
      code: 'declined',
      progress: [{ key: 'assistant:progress.list_records', typeId: 'deal' }, { key: 'k' }],
      retryAfterMs: 1,
      message,
      statement: 'Shall I save it?',
    };
    expect(assistantTurnSchema.parse(done)).toEqual(done);
  });

  it('takes the five states and the three ends of an answer', () => {
    expect(schemas.TURN_STATES).toEqual(['working', 'done', 'stopped', 'cancelled', 'failed']);
    for (const state of schemas.TURN_STATES) expect(answers({ state }), state).toBe(true);
    expect(answers({ state: 'running' })).toBe(false);
    for (const stopped of ['done', 'step_limit', 'declined']) {
      expect(answers({ message: { ...message, stopped } }), stopped).toBe(true);
    }
    expect(answers({ message: { ...message, stopped: 'cancelled' } })).toBe(false);
  });

  it('holds its numbers and the statement to their limits', () => {
    expect(answers({ statement: 'a'.repeat(400) })).toBe(true);
    expect(answers({ statement: 'a'.repeat(401) })).toBe(false);
    for (const wrong of [0, -1, 1.5]) {
      expect(answers({ retryAfterMs: wrong }), `retryAfterMs ${wrong}`).toBe(false);
    }
    expect(answers({ message: { ...message, seq: 1.5 } })).toBe(false);
    expect(answers({ progress: undefined })).toBe(false);
  });

  it('names the refusals of a turn', () => {
    expect(schemas.TURN_REFUSALS).toEqual([
      'feature_off',
      'assistant_off',
      'support_session',
      'preview',
      'conversation_closed',
      'conversation_full',
      'user_day',
      'tenant_day',
      'empty',
    ]);
    expectTypeOf<schemas.TurnRefusal>().toEqualTypeOf<(typeof schemas.TURN_REFUSALS)[number]>();
    expectTypeOf<schemas.AssistantTurn['state']>().toEqualTypeOf<schemas.TurnState>();
  });
});

describe('the parts of an answer', () => {
  it('hold a page, with or without its record', () => {
    const page = { kind: 'page', pageId: other };
    const ofRecord = { ...page, recordId: other };
    expect(answerPartSchema.parse(page)).toEqual(page);
    expect(answerPartSchema.parse(ofRecord)).toEqual(ofRecord);
    expect(answers({ message: { ...message, parts: [page, ofRecord] } })).toBe(true);
    for (const wrong of [
      { kind: 'page' },
      { ...page, pageId: 'home' },
      { ...page, recordId: '1' },
    ]) {
      expect(answerPartSchema.safeParse(wrong).success).toBe(false);
    }
  });

  it('hold a proposal in each of its states, the two new ones last', () => {
    expect(PROPOSAL_STATES).toEqual([
      'proposed',
      'confirmed',
      'dismissed',
      'failed',
      'expired',
      'running',
      'unknown',
    ]);
    const proposal = { kind: 'proposal', proposalId: id, action: 'create', expiresAt: 'later' };
    for (const state of PROPOSAL_STATES) {
      const part = { ...proposal, state };
      expect(answerPartSchema.parse(part), state).toEqual(part);
    }
    expect(answerPartSchema.safeParse({ ...proposal, state: 'begun' }).success).toBe(false);
    // The action of the assistant's own proposals comes with its card (TAS1S05).
    expect(schemas.PROPOSAL_ACTIONS).toEqual(['create', 'update', 'workflow', 'action']);
  });
});
