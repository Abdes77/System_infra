// Where a tenant's AI requests are processed (design part 13, 2.18): a tenant with the feature
// `ai.route_eu` (off unless staff grant it) is served on the eu route (Amazon Bedrock in an EU
// region), every other tenant on the default route. The adapter refuses an eu call it cannot serve
// in the EU; it never moves it to the default route.
import type { AiRoute } from '../adapters/model.ts';

/** The route of a request from the feature keys of its tenant. */
export function routeOf(features: readonly string[]): AiRoute {
  return features.includes('ai.route_eu') ? 'eu' : 'default';
}
