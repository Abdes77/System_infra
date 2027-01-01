// The AI task settings (T13CS01; design part 13, 2.16): the row per task, the per-task partial
// overrides of AI_TASK_OVERRIDES, each malformed form, and the start-up refusal it causes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AI_TASK_SETTINGS,
  AI_TASKS,
  aiTaskOverridesProblem,
  taskSettings,
} from '../../src/ai/tasks.ts';
import { createApp } from '../../src/app.ts';
import {
  AI_TASK_OVERRIDES_INVALID,
  settingsRefusal,
  staffSettingsRefusal,
} from '../../src/domain.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the task settings', () => {
  it('start with chat, workflow.step and builder.propose on the default model at high effort, with 1024 output tokens for the first two', () => {
    expect(AI_TASKS).toEqual([
      'chat',
      'workflow.step',
      'builder.propose',
      'knowledge.playbook',
      'intake.map',
      'assistant',
      'assistant.permit',
      'ads.text',
      'intake.extract',
    ]);
    expect(AI_TASK_SETTINGS['ads.text']).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 8000,
    });
    expect(AI_TASK_SETTINGS.chat).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 1024,
    });
    expect(AI_TASK_SETTINGS['workflow.step']).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 1024,
    });
    vi.stubEnv('AI_TASK_OVERRIDES', '');
    expect(taskSettings('chat')).toEqual(AI_TASK_SETTINGS.chat);
    expect(aiTaskOverridesProblem()).toBeNull();
  });

  it('give builder.propose the default model at high effort and 4096 output tokens (T13ES02a)', () => {
    expect(AI_TASK_SETTINGS['builder.propose']).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 4096,
    });
    vi.stubEnv('AI_TASK_OVERRIDES', '{"builder.propose":{"effort":"medium"}}');
    expect(taskSettings('builder.propose')).toEqual({
      model: 'default',
      effort: 'medium',
      maxOutputTokens: 4096,
    });
    expect(taskSettings('chat')).toEqual(AI_TASK_SETTINGS.chat);
  });

  it('give knowledge.playbook the default model at high effort and 16000 output tokens (TKNW2S05)', () => {
    expect(AI_TASK_SETTINGS['knowledge.playbook']).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 16_000,
    });
    vi.stubEnv('AI_TASK_OVERRIDES', '{"knowledge.playbook":{"effort":"medium"}}');
    expect(taskSettings('knowledge.playbook')).toEqual({
      model: 'default',
      effort: 'medium',
      maxOutputTokens: 16_000,
    });
    expect(taskSettings('builder.propose')).toEqual(AI_TASK_SETTINGS['builder.propose']);
  });

  it('give intake.map the default model at high effort and 8192 output tokens (TIMPAS01A)', () => {
    expect(AI_TASK_SETTINGS['intake.map']).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 8192,
    });
    vi.stubEnv('AI_TASK_OVERRIDES', '{"intake.map":{"effort":"medium"}}');
    expect(taskSettings('intake.map')).toEqual({
      model: 'default',
      effort: 'medium',
      maxOutputTokens: 8192,
    });
    expect(taskSettings('chat')).toEqual(AI_TASK_SETTINGS.chat);
  });

  it('give assistant 2000 and assistant.permit 600 output tokens on the default model at high effort (TAS1S02a)', () => {
    expect(AI_TASK_SETTINGS.assistant).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 2000,
    });
    expect(AI_TASK_SETTINGS['assistant.permit']).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 600,
    });
    vi.stubEnv('AI_TASK_OVERRIDES', '{"assistant.permit":{"effort":"medium"}}');
    expect(taskSettings('assistant.permit')).toEqual({
      model: 'default',
      effort: 'medium',
      maxOutputTokens: 600,
    });
    expect(taskSettings('assistant')).toEqual(AI_TASK_SETTINGS.assistant);
  });

  it('give intake.extract the default model at high effort and 4000 output tokens (TIMPU2S01)', () => {
    expect(AI_TASK_SETTINGS['intake.extract']).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 4000,
    });
  });

  it('merge the task entry of AI_TASK_OVERRIDES over the row, field by field', () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '{"chat":{"effort":"medium"}}');
    expect(taskSettings('chat')).toEqual({
      model: 'default',
      effort: 'medium',
      maxOutputTokens: 1024,
    });
    vi.stubEnv(
      'AI_TASK_OVERRIDES',
      '{"chat":{"model":"claude-haiku-5-5","maxOutputTokens":512,"evidence":"docs/ai-eval/x.md"}}',
    );
    expect(taskSettings('chat')).toEqual({
      model: 'claude-haiku-5-5',
      effort: 'high',
      maxOutputTokens: 512,
      evidence: 'docs/ai-eval/x.md',
    });
    vi.stubEnv('AI_TASK_OVERRIDES', '{}');
    expect(taskSettings('chat')).toEqual(AI_TASK_SETTINGS.chat);
    expect(aiTaskOverridesProblem()).toBeNull();
  });

  it('are read on each call: a changed value takes effect at once', () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '{"chat":{"effort":"low"}}');
    expect(taskSettings('chat').effort).toBe('low');
    vi.stubEnv('AI_TASK_OVERRIDES', '{"chat":{"effort":"medium"}}');
    expect(taskSettings('chat').effort).toBe('medium');
  });

  it.each([
    ['not JSON', '{oops', /not valid JSON/],
    ['an array', '[]', /\(root\)/],
    ['a string', '"chat"', /\(root\)/],
    ['null', 'null', /\(root\)/],
    ['an unknown task', '{"nosuchtask":{"effort":"low"}}', /nosuchtask/],
    ['an unknown field', '{"chat":{"temperature":1}}', /temperature/],
    ['an unknown effort', '{"chat":{"effort":"extreme"}}', /chat\.effort/],
    ['a fractional output limit', '{"chat":{"maxOutputTokens":1.5}}', /chat\.maxOutputTokens/],
    ['a zero output limit', '{"chat":{"maxOutputTokens":0}}', /chat\.maxOutputTokens/],
    ['a negative output limit', '{"chat":{"maxOutputTokens":-5}}', /chat\.maxOutputTokens/],
    ['an output limit as text', '{"chat":{"maxOutputTokens":"512"}}', /chat\.maxOutputTokens/],
    ['an empty model', '{"chat":{"model":""}}', /chat\.model/],
    ['a model as a number', '{"chat":{"model":5}}', /chat\.model/],
    ['evidence as a number', '{"chat":{"evidence":1}}', /chat\.evidence/],
    ['a task entry that is not an object', '{"chat":"high"}', /chat/],
  ])('refuse %s, naming AI_TASK_OVERRIDES and what is wrong', (_label, raw, what) => {
    vi.stubEnv('AI_TASK_OVERRIDES', raw);
    expect(() => taskSettings('chat')).toThrow(/AI_TASK_OVERRIDES/);
    expect(() => taskSettings('chat')).toThrow(what);
    const problem = aiTaskOverridesProblem();
    expect(problem).toMatch(/AI_TASK_OVERRIDES/);
    expect(problem).toMatch(what);
  });
});

describe('settingsRefusal and AI_TASK_OVERRIDES', () => {
  it('names ai-task-overrides-invalid with the problem while the value is malformed', () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '{"chat":{"effort":"extreme"}}');
    const refusal = settingsRefusal();
    expect(AI_TASK_OVERRIDES_INVALID).toBe('ai-task-overrides-invalid');
    expect(refusal?.reason).toBe('ai-task-overrides-invalid');
    expect(refusal?.problem).toBe(aiTaskOverridesProblem());
  });

  it('does not refuse for a valid or unset value', () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '{"chat":{"effort":"medium"}}');
    expect(settingsRefusal()?.reason).not.toBe('ai-task-overrides-invalid');
    vi.stubEnv('AI_TASK_OVERRIDES', '');
    expect(settingsRefusal()?.reason).not.toBe('ai-task-overrides-invalid');
  });

  it('refuses every route of the client API with 503 while health names the reason; the staff API is unchanged', async () => {
    const get = (path: string) =>
      createApp().fetch(new Request(`http://localhost${path}`, { method: 'GET' }));
    vi.stubEnv('AI_TASK_OVERRIDES', '');
    expect(settingsRefusal()).toBeNull();
    expect((await get('/api/nowhere')).status).not.toBe(503);
    vi.stubEnv('AI_TASK_OVERRIDES', '{"chat":{"maxOutputTokens":0}}');
    for (const path of ['/api/health', '/api/build', '/api/nowhere']) {
      const res = await get(path);
      expect(res.status, path).toBe(503);
      expect(await res.json()).toEqual({ ok: false, reason: AI_TASK_OVERRIDES_INVALID });
    }
    expect(staffSettingsRefusal()).toBeNull();
  });
});
