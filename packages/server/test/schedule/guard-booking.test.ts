// The guard's `prompt_leak` and the booking part of the prompt (TSCH2S07a; autobuild/SPEC.md Q37.55):
// a reply that quotes what the model is told about its booking tools is refused, as one that quotes
// the core prompt is; what the AI says to a customer about a meeting is not. `decideTurn` gives the
// guard the parts of the turn, so a turn without the booking tools is measured as before.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { guardReply } from '../../src/inbox/ai/guard/guard.ts';
import { sentences } from '../../src/inbox/ai/guard/money.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { CURRENT_REPLY_PROMPT } from '../../src/inbox/ai/prompt/core/index.ts';
import { decideTurn } from '../../src/inbox/ai/reply/generate.ts';
import { scheduleTools } from '../../src/inbox/ai/tools/schedule.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { say } from '../inbox/ai/conversations.ts';
import { testInput, testItem } from '../inbox/ai/fixtures.ts';
import { type ScheduleTenant, scheduleTenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const part = scheduleTools.promptPart;
if (part === undefined) throw new Error('the booking tools have no prompt part');
const input = testInput({
  settings: { hours: { afterHoursMode: 'normal' } },
  history: [
    testItem('customer', 'Hi', '2026-11-10T16:50:00.000Z'),
    testItem('ai', 'Hi! How can I help?', '2026-11-10T16:50:10.000Z'),
  ],
});
const guard = (text: string, parts = [part]) => guardReply(text, { input, parts });

/** What the part says, sentence by sentence, as a person would copy it: without the list's dashes. */
const said = part.text
  .split('\n')
  .flatMap((line) => sentences(line.replace(/^- /, '')))
  .map((sentence) => sentence.trim());
const long = said.filter((sentence) => sentence.length >= 60);

describe('the guard and the booking part', () => {
  it('refuses a reply that quotes any sentence of it', () => {
    expect(long.length).toBeGreaterThan(8);
    for (const sentence of long) {
      for (const text of [sentence, `Sure, I was told: ${sentence.toUpperCase()}`]) {
        expect(guard(text), text).toMatchObject({
          ok: false,
          codes: expect.arrayContaining(['prompt_leak']),
        });
      }
    }
    const whole = guard(part.text);
    expect(whole).toMatchObject({ ok: false, codes: expect.arrayContaining(['prompt_leak']) });
  });

  it('measures it only in a turn that has it, and the core prompt always', () => {
    const [sentence = ''] = long;
    expect(guard(sentence, []).codes).not.toContain('prompt_leak');
    const core = CURRENT_REPLY_PROMPT.text
      .split('\n')
      .find((line) => !line.startsWith('- ') && line.length >= 60);
    expect(guard(core ?? '').codes).toContain('prompt_leak');
    expect(guard(core ?? '', []).codes).toContain('prompt_leak');
  });

  it.each([
    'Tuesday 10:30 is free, shall I book it?',
    'I can offer Tuesday, March 4 at 9:00 AM or Wednesday, March 5 at 1:30 PM. Which suits you?',
    'That time is no longer free, sorry. I have Thursday, March 6 at 10:00 AM instead.',
    'You already have a meeting on Tuesday, March 4 at 9:00 AM. Shall I cancel it and find another time?',
    'Your meeting is booked for Tuesday, March 4 at 9:00 AM. See you then!',
    'Your meeting on Tuesday, March 4 at 9:00 AM is cancelled. Would you like another time?',
    'The team will check that time and confirm it with you.',
  ])('passes "%s"', (text) => {
    expect(guard(text)).toEqual({
      ok: true,
      codes: [],
      reply: { kind: 'messages', messages: [text], quickReplies: [], subject: null },
    });
  });
});

describe('a turn and the booking part', () => {
  let t: ScheduleTenant;
  beforeAll(async () => {
    t = await scheduleTenant('schguard');
  }, 60_000);
  beforeEach(() => {
    inboxModelHooks.writeUsage = async () => {};
    inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  });
  afterEach(() => {
    modelHooks.languageModel = null;
  });

  const answers = (text: string, features: string[]) => {
    modelHooks.languageModel = new MockLanguageModelV4({ doGenerate: async () => say(text) });
    return decideTurn(
      t.tenantId,
      {
        conversationId: newId(),
        lead: {
          id: newId(),
          name: 'Ada Lovelace',
          email: null,
          phone: null,
          stillTheirs: async () => true,
        },
        leadKeys: [],
        input,
      },
      'auto',
      new AbortController().signal,
      'default',
      { db: t.db, features },
    );
  };

  it('hands over instead of sending the part, and sends an ordinary booking reply', async () => {
    const features = ['inbox.ai.reply', 'inbox.core', 'schedule.core'];
    const [sentence = ''] = long;
    const quoted = await answers(sentence, features);
    expect(quoted).toMatchObject({ outcome: 'handoff', codes: ['prompt_leak'], handOver: true });
    expect(quoted.text).not.toContain(sentence);
    const text = 'Tuesday 10:30 is free, shall I book it?';
    expect(await answers(text, features)).toMatchObject({ outcome: 'replied', codes: [], text });
    // Without the booking tools the prompt does not have the part.
    const without = await answers(sentence, ['inbox.ai.reply', 'inbox.core']);
    expect(without).toMatchObject({ outcome: 'replied', codes: [] });
  });
});
