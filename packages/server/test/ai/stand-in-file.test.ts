// The script file of the model's stand-in (AI_STAND_IN_FILE, step TUI16S02): read anew at each turn,
// only in a local environment, after the fixtures of `setMockFixtures`, and never a reason to fail.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askModel,
  type MockFixture,
  runModelSteps,
  setMockFixtures,
} from '../../src/adapters/model.ts';

let dir = '';
let file = '';
let warn: ReturnType<typeof vi.spyOn>;

const write = (content: unknown) => writeFileSync(file, JSON.stringify(content));
const answers = (text: string): MockFixture[] => [{ match: 'fjord', steps: [{ text }] }];
const ask = async () =>
  await askModel({
    task: 'chat',
    system: 's',
    messages: [{ role: 'user', content: 'What about FJORD?' }],
    tools: {},
  });
/** What the stand-in does without a fixture: it reads the schema first. */
const DEFAULT = { text: '', toolCalls: [{ id: 'mock-0-0', name: 'describe_schema', input: {} }] };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'stand-in-'));
  file = join(dir, 'answers.json');
  for (const name of [
    'ANTHROPIC_API_KEY',
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
  ]) {
    vi.stubEnv(name, '');
  }
  vi.stubEnv('APP_ENV', 'development');
  vi.stubEnv('AI_STAND_IN_FILE', file);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  setMockFixtures([]);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('the script file of the stand-in', () => {
  it('answers with the tool calls and the text of the file, one step per tool round', async () => {
    const call = { name: 'totals', input: { typeId: 'x' } };
    write([{ match: 'fjord', steps: [{ toolCalls: [call] }, { text: 'got {{last}}' }] }]);
    const first = await ask();
    expect(first.toolCalls).toEqual([{ id: 'mock-0-0', ...call }]);
    const second = await askModel({
      task: 'chat',
      system: 's',
      messages: [
        { role: 'user', content: 'What about fjord?' },
        { role: 'assistant', content: '', toolCalls: first.toolCalls },
        {
          role: 'tool',
          results: [{ id: 'mock-0-0', name: 'totals', output: { n: 3 }, isError: false }],
        },
      ],
      tools: {},
    });
    expect(second).toMatchObject({ text: 'got {"n":3}', toolCalls: [], stop: 'end' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('is read where APP_ENV is test too', async () => {
    vi.stubEnv('APP_ENV', 'test');
    write(answers('from the file'));
    expect((await ask()).text).toBe('from the file');
  });

  it('is read anew at each turn', async () => {
    write(answers('one'));
    expect((await ask()).text).toBe('one');
    write(answers('two'));
    expect((await ask()).text).toBe('two');
    rmSync(file);
    expect(await ask()).toMatchObject(DEFAULT);
  });

  it('answers a run of steps without a task too', async () => {
    write(answers('from the file'));
    const run = await runModelSteps({
      system: 's',
      messages: [{ role: 'user', content: 'What about fjord?' }],
      tools: () => ({}),
      maxSteps: 1,
    });
    expect(run.text).toBe('from the file');
  });

  it('missing: as without one, and nothing is said', async () => {
    expect(await ask()).toMatchObject(DEFAULT);
    vi.stubEnv('AI_STAND_IN_FILE', '');
    expect(await ask()).toMatchObject(DEFAULT);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['not JSON', '[{"match": "fjord", "secret-content'],
    ['not an array', '{"match":"fjord","steps":[{"text":"secret-content"}]}'],
    ['not fixtures', '[{"match":"fjord","steps":[{"txt":"secret-content"}]}]'],
  ])('broken (%s): as without one, with a warning that names the path only', async (_, content) => {
    writeFileSync(file, content);
    expect(await ask()).toMatchObject(DEFAULT);
    expect(warn).toHaveBeenCalledTimes(1);
    const said = JSON.stringify(warn.mock.calls);
    expect(said).toContain(file);
    expect(said).not.toContain('secret-content');
  });

  const expectIgnored = async () => {
    write(answers('from the file'));
    expect(await ask()).toMatchObject(DEFAULT);
    writeFileSync(file, 'broken');
    expect(await ask()).toMatchObject(DEFAULT);
    expect(warn).not.toHaveBeenCalled();
  };

  it('ignored where APP_ENV is production', async () => {
    vi.stubEnv('APP_ENV', 'production');
    await expectIgnored();
  });

  it.each(['staging', ''])('ignored where APP_ENV is "%s"', async (env) => {
    vi.stubEnv('APP_ENV', env);
    await expectIgnored();
  });

  it('setMockFixtures wins over the file, which answers what they do not match', async () => {
    write(answers('from the file'));
    setMockFixtures(answers('from the test'));
    expect((await ask()).text).toBe('from the test');
    setMockFixtures([{ match: 'something else', steps: [{ text: 'from the test' }] }]);
    expect((await ask()).text).toBe('from the file');
  });
});
