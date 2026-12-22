// The tools of an AI turn (TINB3S02, QINB.44), from the cases of the source's
// `packages/ai/src/tools/definitions.test.ts` that concern the three kept tools: one tool per
// action of the contract, a valid input mapped to an action the contract accepts, the field
// names, the checks of ranges and choices. Added: an id or any extra key the model adds is
// dropped, a bad input gives the model an error result and records nothing (also through the
// SDK), a tool records once per turn, and `extra` adds a tool but cannot replace a kept one.
import { generateText, type ToolExecutionOptions, tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { TurnAction } from '../../../src/inbox/ai/contract.ts';
import {
  findTurnTool,
  TURN_TOOL_NAMES,
  TURN_TOOLS,
  TurnToolInputError,
  turnTools,
} from '../../../src/inbox/ai/tools/definitions.ts';

const VALID: Readonly<Record<string, unknown>> = {
  end_conversation: { reason: 'Customer said goodbye.', disposition: 'completed' },
  handoff_to_human: { reason: 'Asked for the owner.', urgency: 'normal' },
  mark_not_a_fit: { category: 'spam', reason: 'Bulk advertising.' },
};

const options = { toolCallId: 'call-1', messages: [] } as unknown as ToolExecutionOptions<never>;

/** Calls one tool of a fresh turn; the actions it recorded and what the model reads back. */
async function call(name: string, input: unknown, actions: TurnAction[] = []) {
  const tools = turnTools(actions);
  const execute = tools[name]?.execute;
  if (!execute) throw new Error(`no tool ${name}`);
  const output = await (execute as (i: unknown, o: unknown) => Promise<string>)(input, options);
  return { actions, output };
}

describe('turn tools', () => {
  it('has one tool per action of the contract, and only the three kept ones', () => {
    const actions = TurnAction.options.map((option) => option.shape.type.value).sort();
    expect([...TURN_TOOL_NAMES].sort()).toEqual(actions);
    expect(Object.keys(turnTools([])).sort()).toEqual([
      'end_conversation',
      'handoff_to_human',
      'mark_not_a_fit',
    ]);
  });

  it.each(Object.entries(VALID))(
    '%s maps a valid input to an action the contract accepts',
    async (name, input) => {
      const { actions, output } = await call(name, input);
      expect(actions).toHaveLength(1);
      expect(actions[0]?.type).toBe(name);
      expect(TurnAction.safeParse(actions[0]).success).toBe(true);
      expect(output).toMatch(/^status: deferred/);
    },
  );

  it("maps the tool's field names to the contract's, with the source's result texts", async () => {
    expect((await call('mark_not_a_fit', VALID.mark_not_a_fit)).actions).toEqual([
      { type: 'mark_not_a_fit', category: 'spam', reason: 'Bulk advertising.' },
    ]);
    const handoff = await call('handoff_to_human', { reason: '  Asked twice. ', urgency: 'high' });
    expect(handoff.actions).toEqual([
      { type: 'handoff_to_human', reason: 'Asked twice.', urgency: 'high' },
    ]);
    expect(handoff.output).toContain(
      'A person takes over after this reply. Tell the customer as the handoff rules describe, and ask nothing further.',
    );
    const ended = await call('end_conversation', {
      reason: 'Spam.',
      disposition: 'stop_replying',
    });
    expect(ended.output).toBe('status: deferred\ndata: {"disposition":"stop_replying"}');
    expect((await call('mark_not_a_fit', VALID.mark_not_a_fit)).output).toContain(
      'Close the conversation politely',
    );
  });

  it('checks ranges and choices: a bad input is an error for the model and records nothing', async () => {
    const bad: [string, unknown][] = [
      ['handoff_to_human', { reason: 'x', urgency: 'extreme' }],
      ['handoff_to_human', { urgency: 'normal' }],
      ['mark_not_a_fit', { category: 'boring', reason: 'x' }],
      ['mark_not_a_fit', { category: 'spam', reason: '' }],
      ['end_conversation', { reason: '  ', disposition: 'completed' }],
      ['end_conversation', { reason: 'x', disposition: 'forever' }],
      ['end_conversation', 'done'],
    ];
    for (const [name, input] of bad) {
      const actions: TurnAction[] = [];
      await expect(call(name, input, actions), `${name} ${JSON.stringify(input)}`).rejects.toThrow(
        TurnToolInputError,
      );
      expect(actions).toEqual([]);
    }
    await expect(call('handoff_to_human', { reason: 'x', urgency: 'extreme' })).rejects.toThrow(
      /The input was not valid and nothing was done\. urgency:/,
    );
  });

  it('drops a conversation id or any other key the model adds', async () => {
    const { actions } = await call('handoff_to_human', {
      ...(VALID.handoff_to_human as object),
      conversationId: '0190a3f0-0000-7000-8000-000000000001',
      conversation_id: 'c-1',
      leadId: 'l-1',
      note: 'extra',
    });
    expect(actions).toEqual([
      { type: 'handoff_to_human', reason: 'Asked for the owner.', urgency: 'normal' },
    ]);
  });

  it('no input schema has an id field', () => {
    for (const t of TURN_TOOLS) {
      const schema = z.toJSONSchema(t.inputSchema) as { properties: Record<string, unknown> };
      expect(Object.keys(schema.properties).filter((k) => /id$/i.test(k))).toEqual([]);
    }
    expect(findTurnTool('book_meeting')).toBeUndefined();
  });

  it('records each tool once per turn; a repeat is rejected', async () => {
    const actions: TurnAction[] = [];
    await call('handoff_to_human', VALID.handoff_to_human, actions);
    const again = await call('handoff_to_human', { reason: 'Again.', urgency: 'high' }, actions);
    expect(again.output).toMatch(/^status: rejected/);
    await call('mark_not_a_fit', VALID.mark_not_a_fit, actions);
    expect(actions.map((a) => a.type)).toEqual(['handoff_to_human', 'mark_not_a_fit']);
    expect(actions[0]).toMatchObject({ reason: 'Asked for the owner.' });
  });

  it('`extra` adds a tool but cannot replace a kept one', () => {
    const extraTool = tool({
      description: 'x',
      inputSchema: z.object({}),
      execute: async () => 'ok',
    });
    expect(Object.keys(turnTools([], { update_lead_fields: extraTool }))).toContain(
      'update_lead_fields',
    );
    expect(() => turnTools([], { handoff_to_human: extraTool })).toThrow(/cannot replace/);
  });
});

describe('through the AI SDK', () => {
  type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
  const usage: GenerateResult['usage'] = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  };
  const step = (input: unknown): GenerateResult => ({
    content: [
      {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'handoff_to_human',
        input: JSON.stringify(input),
      },
    ],
    finishReason: { unified: 'tool-calls', raw: 'tool_use' },
    usage,
    warnings: [],
  });
  const done: GenerateResult = {
    content: [{ type: 'text', text: 'ok' }],
    finishReason: { unified: 'stop', raw: 'end_turn' },
    usage,
    warnings: [],
  };

  async function run(input: unknown) {
    const model = new MockLanguageModelV4({ doGenerate: [step(input), done] });
    const actions: TurnAction[] = [];
    await generateText({
      model,
      messages: [{ role: 'user', content: 'Hi' }],
      tools: turnTools(actions),
      stopWhen: () => false,
      prepareStep: ({ stepNumber }) => (stepNumber >= 1 ? { toolChoice: 'none' } : undefined),
    });
    const fed = model.doGenerateCalls[1]?.prompt.flatMap((m) =>
      m.role === 'tool' ? m.content : [],
    );
    return { actions, fed: fed?.[0] };
  }

  it('a bad input reaches the model as an error result and records nothing', async () => {
    const { actions, fed } = await run({ reason: 'x', urgency: 'extreme' });
    expect(actions).toEqual([]);
    expect(fed).toMatchObject({ type: 'tool-result', toolName: 'handoff_to_human' });
    expect(String((fed as { output: { type: string } }).output.type)).toMatch(/^error/);
  });

  it('an id the model adds is dropped before the action is recorded', async () => {
    const { actions, fed } = await run({
      reason: 'Asked for a person.',
      urgency: 'normal',
      conversation_id: 'c-9',
    });
    expect(actions).toEqual([
      { type: 'handoff_to_human', reason: 'Asked for a person.', urgency: 'normal' },
    ]);
    expect(fed).toMatchObject({ output: { type: 'text' } });
  });
});
