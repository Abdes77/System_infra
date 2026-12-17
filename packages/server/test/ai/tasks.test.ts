// The AI task settings (T13CS01; design part 13, 2.16): the row per task, the per-task partial
// overrides of AI_TASK_OVERRIDES, each malformed form, and the start-up refusal it causes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AI_TASK_SETTINGS,
  AI_TASKS,
  aiTaskOverridesProblem,
  taskSettings,
} from '../../src/ai/tasks.ts';
import { AI_TASK_OVERRIDES_INVALID, settingsRefusal } from '../../src/domain.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the task settings', () => {
  it('start with chat on the default model at high effort and 1024 output tokens', () => {
    expect(AI_TASKS).toEqual(['chat']);
    expect(AI_TASK_SETTINGS.chat).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 1024,
    });
    vi.stubEnv('AI_TASK_OVERRIDES', '');
    expect(taskSettings('chat')).toEqual(AI_TASK_SETTINGS.chat);
    expect(aiTaskOverridesProblem()).toBeNull();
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
});
