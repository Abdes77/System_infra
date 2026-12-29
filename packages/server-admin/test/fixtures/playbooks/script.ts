// Model steps of a playbook generation, as the AI SDK's `MockLanguageModelV4` answers them
// (TKNW2S05). Adapted from the search blocks and scripted responses of
// packages/knowledge/src/testing/playbook-fixtures.ts of the owner's repository (THIRD_PARTY.md):
// the same recorded searches in the form `@ai-sdk/anthropic` gives them (a provider-executed
// `web_search` call, its result list, a url source per page), and the calls of the two client tools.
import type { PlaybookDocument } from '@erp/knowledge/playbooks';
import type { MockLanguageModelV4 } from 'ai/test';

export type ModelStep = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type Content = ModelStep['content'];
type Page = PlaybookDocument['sources'][number];

/** What one scripted step costs. */
export const STEP_TOKENS = 1_100;
const USAGE: ModelStep['usage'] = {
  inputTokens: { total: 1_000, noCache: 1_000, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 100, text: 100, reasoning: 0 },
};

let ids = 0;
const nextId = (prefix: string) => {
  ids += 1;
  return `${prefix}_fixture_${String(ids).padStart(4, '0')}`;
};

/** A step that ends by itself: with a client tool call `tool_use`, else as `raw` says. */
export function step(content: Content, raw = 'end_turn'): ModelStep {
  const calls = content.some((part) => part.type === 'tool-call' && !part.providerExecuted);
  return {
    content,
    finishReason: calls
      ? { unified: 'tool-calls', raw: 'tool_use' }
      : { unified: raw === 'refusal' ? 'content-filter' : 'stop', raw },
    usage: USAGE,
    warnings: [],
  };
}

export const prose = (text: string): Content => [{ type: 'text', text }];

/** The call of a search the provider runs, without what it returned. */
export function searchCall(query: string): { id: string; content: Content } {
  const id = nextId('srvtoolu');
  return {
    id,
    content: [
      {
        type: 'tool-call',
        toolCallId: id,
        toolName: 'web_search',
        input: JSON.stringify({ query }),
        providerExecuted: true,
      },
    ],
  };
}

/** What a search returned: the result list and a url source per page. */
export function searchResult(id: string, pages: readonly Page[]): Content {
  return [
    {
      type: 'tool-result',
      toolCallId: id,
      toolName: 'web_search',
      result: pages.map((page) => ({
        type: 'web_search_result',
        url: page.url,
        title: page.title,
        pageAge: 'October 2, 2026',
        encryptedContent: `encrypted:${page.url}`,
      })),
    },
    ...pages.map((page) => ({
      type: 'source' as const,
      sourceType: 'url' as const,
      id: nextId('source'),
      url: page.url,
      title: page.title,
      providerMetadata: { anthropic: { pageAge: 'October 2, 2026' } },
    })),
  ];
}

/** A search the model ran and what it returned. */
export function search(query: string, pages: readonly Page[]): Content {
  const { id, content } = searchCall(query);
  return [...content, ...searchResult(id, pages)];
}

/** A search that came back as an error. */
export function failedSearch(query: string, errorCode: string): Content {
  const { id, content } = searchCall(query);
  return [
    ...content,
    {
      type: 'tool-result',
      toolCallId: id,
      toolName: 'web_search',
      isError: true,
      result: { type: 'web_search_tool_result_error', errorCode },
    },
  ];
}

function clientCall(toolName: string, input: unknown): Content {
  return [
    { type: 'tool-call', toolCallId: nextId('toolu'), toolName, input: JSON.stringify(input) },
  ];
}

export const finishStep = (number: number, notes = `Notes of step ${number}.`): Content =>
  clientCall('finish_research_step', { step: number, notes });

export const submit = (document: unknown): Content => clientCall('submit_playbook', document);

/** The three research steps of a run: every page is returned by one of the searches. */
export function research(trade: string, pages: readonly Page[]): [ModelStep, ModelStep, ModelStep] {
  const topic = (index: number, about: string) =>
    step([
      ...search(
        `${trade} ${about}`,
        pages.filter((_, at) => at % 3 === index),
      ),
      ...finishStep(index + 1),
    ]);
  return [
    topic(0, 'common jobs and customer language'),
    topic(1, 'urgency and qualifying'),
    topic(2, 'prices, seasons and permits'),
  ];
}
