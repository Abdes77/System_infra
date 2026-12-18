// Where a tenant's AI requests are processed (design part 13, 2.18): a tenant with the feature
// `ai.route_eu` (off unless staff grant it) is served on the eu route (Amazon Bedrock in an EU
// region), every other tenant on the default route. The adapter refuses an eu call it cannot serve
// in the EU; it never moves it to the default route.
import type { AiRoute } from '../adapters/model.ts';

/**
 * The route of a request from the feature keys of its tenant. A context that carries no list of
 * features has none granted, so `ai.route_eu` is off there as for an empty list (off unless granted).
 */
export function routeOf(features: readonly string[] | undefined): AiRoute {
  return features?.includes('ai.route_eu') === true ? 'eu' : 'default';
}
