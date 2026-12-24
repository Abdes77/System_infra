// Why a call of the playbook research failed (TKNW2S08, carried over from TKNW2S05 and S05b): the
// runner's log line names the class and the status of the error, so a request the provider refuses
// and a malformed `AI_TASK_OVERRIDES` are told from an outage. The row, the outcome and the code
// stay as they were, and nothing of the error's message, request or key is in any of them.
import { modelHooks } from '@erp/server/adapters';
import { APICallError, RetryError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runPlaybookTick } from '../../src/playbooks/runner.ts';
import { openGeneration } from '../../src/playbooks/store.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';

/** Stands in the message, the URL, the request and the answer of every error here. */
const SECRET = 'sk-ant-never-logged';

let scratch: ScratchPlatform;
let logged: string[];

function useScratch(): void {
  for (const [name, url] of Object.entries(scratch.env)) vi.stubEnv(name, url);
  for (const name of ['ANTHROPIC_API_KEY', 'AI_MODEL', 'AI_FALLBACK_MODEL', 'AI_TASK_OVERRIDES']) {
    vi.stubEnv(name, '');
  }
}

beforeAll(() => {
  scratch = createScratchPlatform('playbookcause');
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  useScratch();
  logged = [];
  for (const method of ['log', 'error', 'warn'] as const) {
    vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
      logged.push(parts.map(String).join(' '));
    });
  }
});

afterEach(async () => {
  await scratch.admin.query('delete from platform.knowledge_playbooks');
  modelHooks.languageModel = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

afterAll(() => scratch?.drop(), SCRATCH_TIMEOUT_MS);

const answered = (statusCode: number) =>
  new APICallError({
    message: `status ${statusCode}: ${SECRET}`,
    url: `https://api.anthropic.com/v1/messages?key=${SECRET}`,
    requestBodyValues: { key: SECRET },
    responseBody: SECRET,
    statusCode,
    isRetryable: false,
  });

/** One pass whose model call fails with `error`: the log line's end. */
async function causeOf(error: unknown): Promise<string> {
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => {
      throw error;
    },
  });
  const brief = {
    segment: { slug: 'roofing', name: 'Roofing', description: null },
    regions: [],
    today: '2026-12-23',
  };
  await openGeneration({ segment: 'roofing', brief, staffId: null });
  const result = await runPlaybookTick();
  // The outcome is what it was: a code and a count.
  expect(result).toEqual({ kind: 'retry', code: 'playbook_model_failed', tokens: 0 });
  const [row] = await scratch.admin.query<{ text: string; status: string }>(
    `select status, p::text as text from platform.knowledge_playbooks p where segment = 'roofing'`,
  );
  expect(row?.status).toBe('generating');
  const start = 'playbook research: retry playbook_model_failed attempt=1 tokens=0';
  const line = logged.find((text) => text.startsWith(start)) ?? '';
  const cause = line.slice(start.length);
  expect(cause).toMatch(/^ error=\w+( status=\d+)?$/);
  expect(row?.text).not.toContain(cause.trim());
  expect(`${row?.text}${logged.join('\n')}`).not.toContain(SECRET);
  return cause;
}

describe('the cause of playbook_model_failed in the log', () => {
  it('names a request the provider refuses by its status', async () => {
    expect(await causeOf(answered(400))).toBe(' error=AI_APICallError status=400');
  });

  it('names an outage, with the status when the provider answered', async () => {
    expect(await causeOf(answered(529))).toBe(' error=ModelUnavailableError status=529');
  });

  it('keeps the status of a call that failed after its retries', async () => {
    const error = new RetryError({
      message: SECRET,
      reason: 'maxRetriesExceeded',
      errors: [answered(503)],
    });
    expect(await causeOf(error)).toBe(' error=ModelUnavailableError status=503');
  });

  it('names an outage without an answer', async () => {
    expect(await causeOf(new TypeError('fetch failed'))).toBe(' error=ModelUnavailableError');
  });

  it('tells a malformed AI_TASK_OVERRIDES from an outage, without its text', async () => {
    vi.stubEnv('AI_TASK_OVERRIDES', `{"${SECRET}"`);
    expect(await causeOf(new Error('never asked'))).toBe(' error=Error');
  });

  it('writes no text of an error whose name is none', async () => {
    const odd = Object.assign(new Error(SECRET), { name: `${SECRET} name` });
    expect(await causeOf(odd)).toBe(' error=unknown');
  });
});
