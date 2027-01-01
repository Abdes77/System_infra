// Adapted from the ledger cases of packages/knowledge/src/playbooks/generate.test.ts and the search
// blocks of packages/knowledge/src/testing/playbook-fixtures.ts of the owner's repository
// (THIRD_PARTY.md), plus the forms of the AI SDK (`ai` 7, `@ai-sdk/anthropic` 4).
import { describe, expect, it } from 'vitest';

import {
  createSearchLedger,
  findSource,
  type PlaybookDocument,
  recordSearches,
} from '../../src/playbooks/index.ts';
import { ROOFING_SOURCES } from './fixtures.ts';

type Page = PlaybookDocument['sources'][number];

const [A, B, C, D] = ROOFING_SOURCES as [Page, Page, Page, Page];

/** A search and what it returned, as the raw blocks of the Anthropic API. */
const searchBlocks = (query: string, results: readonly Page[]) => [
  { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query } },
  {
    type: 'web_search_tool_result',
    tool_use_id: 'srvtoolu_1',
    content: results.map((result) => ({
      type: 'web_search_result',
      url: result.url,
      title: result.title,
      encrypted_content: 'encrypted',
      page_age: 'April 30, 2026',
    })),
  },
];

/** The result list of the provider's web search (`webSearch_20250305OutputSchema`). */
const sdkResults = (results: readonly Page[]) =>
  results.map((result) => ({
    type: 'web_search_result',
    url: result.url,
    title: result.title,
    pageAge: 'April 30, 2026',
    encryptedContent: 'encrypted',
  }));

const urls = (ledger: ReturnType<typeof createSearchLedger>) =>
  [...ledger.sources.values()].map((source) => source.url);

describe('the search ledger, raw Anthropic blocks', () => {
  it('reads results and citations wherever they are, and counts searches and errors', () => {
    const ledger = createSearchLedger();
    recordSearches(ledger, [
      ...searchBlocks('one', [A]),
      {
        type: 'text',
        text: 'A note.',
        citations: [
          { type: 'web_search_result_location', url: B.url, title: B.title, cited_text: 'x' },
        ],
      },
      { type: 'server_tool_use', id: 'srvtoolu_2', name: 'web_search', input: { query: 'two' } },
      {
        type: 'web_search_tool_result',
        tool_use_id: 'srvtoolu_2',
        content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' },
      },
      // Results nested in the output of a code execution call (dynamic filtering).
      {
        type: 'bash_code_execution_tool_result',
        content: { nested: [{ type: 'web_search_result', url: C.url, title: '  ' }] },
      },
      { type: 'web_search_result', url: 'javascript:alert(1)', title: 'not a page' },
    ]);
    expect(ledger.searches).toBe(2);
    expect([...ledger.errors.entries()]).toEqual([['max_uses_exceeded', 1]]);
    expect(urls(ledger)).toEqual([A.url, B.url, C.url]);
    expect(findSource(ledger, A.url)).toEqual({ ...A, pageAge: 'April 30, 2026' });
    // A result without a title falls back to its address.
    expect(findSource(ledger, C.url)).toEqual({ url: C.url, title: C.url, pageAge: null });
  });

  it('matches a cited URL despite www, a trailing slash, a fragment or letter case', () => {
    const ledger = createSearchLedger();
    recordSearches(ledger, searchBlocks('q', ROOFING_SOURCES));
    const cited = (url: string) => findSource(ledger, url) !== null;
    expect(cited(D.url)).toBe(true);
    expect(cited(`${D.url}/#permits`)).toBe(true);
    expect(cited(D.url.replace('https://', 'https://WWW.'))).toBe(true);
    expect(cited(`${D.url}/other`)).toBe(false);
    expect(cited(D.url.replace('building-codes', 'building-code'))).toBe(false);
    expect(cited('not a url')).toBe(false);
  });

  it('takes nothing from a value that is no content', () => {
    const ledger = createSearchLedger();
    for (const value of [null, undefined, 'https://example.com', 3, {}, []]) {
      recordSearches(ledger, value);
    }
    expect(ledger).toEqual(createSearchLedger());
  });
});

describe('the search ledger, the AI SDK', () => {
  const call = (toolCallId: string, query: string) => ({
    type: 'tool-call',
    toolCallId,
    toolName: 'web_search',
    input: { query },
    providerExecuted: true,
  });

  it('reads the search results of stored messages', () => {
    const ledger = createSearchLedger();
    recordSearches(ledger, [
      { role: 'user', content: 'Research roofing.' },
      {
        role: 'assistant',
        content: [
          call('srvtoolu_1', 'one'),
          {
            type: 'tool-result',
            toolCallId: 'srvtoolu_1',
            toolName: 'web_search',
            output: { type: 'json', value: sdkResults([A, B]) },
          },
          call('srvtoolu_2', 'two'),
          {
            type: 'tool-result',
            toolCallId: 'srvtoolu_2',
            toolName: 'web_search',
            output: {
              type: 'error-json',
              value: { type: 'web_search_tool_result_error', errorCode: 'max_uses_exceeded' },
            },
          },
          {
            type: 'text',
            text: 'A note.',
            providerOptions: {
              anthropic: {
                citations: [{ type: 'web_search_result_location', url: C.url, title: C.title }],
              },
            },
          },
        ],
      },
    ]);
    expect(ledger.searches).toBe(2);
    expect([...ledger.errors.entries()]).toEqual([['max_uses_exceeded', 1]]);
    expect(urls(ledger)).toEqual([A.url, B.url, C.url]);
    expect(findSource(ledger, A.url)).toEqual({ ...A, pageAge: 'April 30, 2026' });
  });

  it('reads the content parts of a step: results, errors and url sources', () => {
    const ledger = createSearchLedger();
    recordSearches(ledger, [
      call('srvtoolu_1', 'one'),
      {
        type: 'tool-result',
        toolCallId: 'srvtoolu_1',
        toolName: 'web_search',
        input: { query: 'one' },
        // A list without the block type, a title or an age still names its pages.
        output: [
          { url: A.url, title: A.title, pageAge: '2 days ago' },
          { url: B.url, title: null, pageAge: null },
          'text',
          { title: 'no address' },
        ],
        providerExecuted: true,
      },
      {
        type: 'source',
        sourceType: 'url',
        id: 's1',
        url: C.url,
        title: C.title,
        providerMetadata: { anthropic: { pageAge: 'May 2, 2026' } },
      },
      { type: 'source', sourceType: 'document', id: 's2', url: D.url, title: D.title },
      {
        type: 'tool-error',
        toolCallId: 'srvtoolu_2',
        toolName: 'web_search',
        input: { query: 'two' },
        error: { type: 'web_search_tool_result_error', errorCode: 'unavailable' },
      },
    ]);
    expect(ledger.searches).toBe(1);
    expect([...ledger.errors.entries()]).toEqual([['unavailable', 1]]);
    expect([...ledger.sources.values()]).toEqual([
      { ...A, pageAge: '2 days ago' },
      { url: B.url, title: B.url, pageAge: null },
      { ...C, pageAge: 'May 2, 2026' },
    ]);
  });

  it('never takes a page from what the model wrote as the input of a call', () => {
    const ledger = createSearchLedger();
    const forged = { sources: [{ type: 'web_search_result', url: A.url, title: A.title }] };
    recordSearches(ledger, [
      { type: 'tool-call', toolCallId: 't1', toolName: 'submit_playbook', input: forged },
      {
        type: 'tool-result',
        toolCallId: 't1',
        toolName: 'submit_playbook',
        input: forged,
        output: { type: 'json', value: [{ url: B.url, title: B.title }] },
      },
      { type: 'tool_use', id: 't2', name: 'submit_playbook', input: forged },
      { type: 'server_tool_use', id: 't3', name: 'code_execution', input: forged },
      { type: 'server_tool_use', id: 't4', name: 'web_search', input: forged },
    ]);
    expect(urls(ledger)).toEqual([]);
    expect(ledger.searches).toBe(1);
  });
});
