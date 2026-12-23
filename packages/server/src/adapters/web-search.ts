// The model's web search (TKNW2S05): Anthropic's own server tool as the AI SDK gives it, for the
// tools of `runModelSteps`, always under the name `web_search`. The provider runs the searches while
// the model answers; nothing here makes a request. The version of 5 March 2025 on purpose: its
// results come straight in the answer (`web_search_result` items and url sources), where the newer
// versions may filter them through code execution.
//
// Search is ready exactly when `stepsModelReady('default')` is true. Only the default route has it
// (Bedrock has no web search). Nothing here looks at what a run carries, and a tenant without
// `ai.route_eu` is on the default route too: give this tool only to runs without a tenant's data,
// because the model's queries leave the platform.
import { anthropic } from '@ai-sdk/anthropic';

export interface WebSearchOptions {
  /** The most searches of one request to the provider, so of one model step. */
  maxUses: number;
}

/** The provider's web search tool, given to `runModelSteps` as the tool `web_search`. */
export function webSearchTool({ maxUses }: WebSearchOptions) {
  return anthropic.tools.webSearch_20250305({ maxUses });
}
