// The pages a web search returned (TKNW2S03, Q37.22). Ported from the
// owner's Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/knowledge/src/playbooks/sources.ts`; owner's own code; THIRD_PARTY.md). Changes: reads
// the AI SDK's content parts and stored messages besides the raw Anthropic blocks, and never what
// the model wrote as the input of a tool call.
//
// A generated playbook may cite only pages in this ledger: a source the search never returned is
// a source the model made up or remembered, and neither grounds the document.
//
// Pages are collected wherever they sit in the content: every `web_search_result` (a result) and
// `web_search_result_location` (a citation on the model's text), also nested in the result of a
// code execution call; the list a `web_search` tool result holds; every `source` part with a URL.
import { normalizeUrl } from './document.ts';

export interface SearchSource {
  readonly url: string;
  readonly title: string;
  /** When the page was last updated, as the search reports it ("April 30, 2025"). */
  readonly pageAge: string | null;
}

export interface SearchLedger {
  /** Pages by normalized URL (`normalizeUrl`). */
  readonly sources: Map<string, SearchSource>;
  /** Searches the model ran. */
  searches: number;
  /** Searches that came back as an error, by error code. */
  readonly errors: Map<string, number>;
}

export function createSearchLedger(): SearchLedger {
  return { sources: new Map(), searches: 0, errors: new Map() };
}

const MAX_DEPTH = 12;
const SEARCH_TOOL = 'web_search';

type Fields = Readonly<Record<string, unknown>>;

function fields(value: unknown): Fields | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

/** The first of the values that is a text with something in it, trimmed. */
function textOf(...values: readonly unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }
  return null;
}

/** Adds the page a record names, the first time it is seen. */
function addPage(record: Fields, ledger: SearchLedger): void {
  const url = record.url;
  if (typeof url !== 'string') return;
  const key = normalizeUrl(url);
  if (key === null || ledger.sources.has(key)) return;
  const metadata = fields(fields(record.providerMetadata)?.anthropic);
  ledger.sources.set(key, {
    url,
    title: textOf(record.title) ?? url,
    pageAge: textOf(record.page_age, record.pageAge, metadata?.pageAge),
  });
}

function visit(value: unknown, ledger: SearchLedger, depth: number): void {
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(value)) {
    for (const item of value) visit(item, ledger, depth + 1);
    return;
  }
  const record = fields(value);
  if (record === null) return;
  switch (record.type) {
    case 'web_search_result':
    case 'web_search_result_location':
      addPage(record, ledger);
      return;
    case 'source':
      if (record.sourceType === 'url') addPage(record, ledger);
      return;
    // A call: its input is the model's own text, so a page named there was not searched for.
    case 'server_tool_use':
    case 'tool_use':
      if (record.type === 'server_tool_use' && record.name === SEARCH_TOOL) ledger.searches += 1;
      return;
    case 'tool-call':
      if (record.toolName === SEARCH_TOOL) ledger.searches += 1;
      return;
    // What a call answered; the part also repeats the input, which is not read.
    case 'tool-result': {
      const output = record.output;
      // In a stored message the list is the `value` of the output.
      const results = Array.isArray(output) ? output : fields(output)?.value;
      if (record.toolName === SEARCH_TOOL && Array.isArray(results)) {
        for (const result of results) {
          const page = fields(result);
          if (page !== null) addPage(page, ledger);
        }
        return;
      }
      visit(output, ledger, depth + 1);
      return;
    }
    case 'tool-error':
      visit(record.error, ledger, depth + 1);
      return;
    case 'web_search_tool_result_error': {
      const code = textOf(record.error_code, record.errorCode) ?? 'unknown';
      ledger.errors.set(code, (ledger.errors.get(code) ?? 0) + 1);
      return;
    }
    default:
      for (const child of Object.values(record)) visit(child, ledger, depth + 1);
  }
}

/**
 * Adds the searches, pages and errors of a model's content to the ledger: the blocks of an
 * Anthropic response, the content parts of the AI SDK, or messages holding either. A page counts
 * once however often it is read; a search counts each time, so record each content once.
 */
export function recordSearches(ledger: SearchLedger, content: unknown): void {
  visit(content, ledger, 0);
}

/** The page the search returned for this URL, if it did. */
export function findSource(ledger: SearchLedger, url: string): SearchSource | null {
  const key = normalizeUrl(url);
  return key === null ? null : (ledger.sources.get(key) ?? null);
}
