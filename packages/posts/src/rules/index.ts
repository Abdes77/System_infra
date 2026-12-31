// The rules of the seven networks: read once when the package is loaded, so a broken file stops the start,
// and frozen at every depth, so no caller changes what the next one reads.
import type { ChannelRules, Network } from '../rules.ts';
import facebook from './facebook.json' with { type: 'json' };
import googleBusiness from './google_business.json' with { type: 'json' };
import instagram from './instagram.json' with { type: 'json' };
import linkedin from './linkedin.json' with { type: 'json' };
import { readRules } from './schema.ts';
import tiktok from './tiktok.json' with { type: 'json' };
import x from './x.json' with { type: 'json' };
import youtube from './youtube.json' with { type: 'json' };

/** `value` itself, frozen at every depth. */
export function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const one of Object.values(value)) freeze(one);
    Object.freeze(value);
  }
  return value;
}

const ALL: Readonly<Record<Network, ChannelRules>> = freeze({
  facebook: readRules(facebook),
  instagram: readRules(instagram),
  linkedin: readRules(linkedin),
  google_business: readRules(googleBusiness),
  tiktok: readRules(tiktok),
  x: readRules(x),
  youtube: readRules(youtube),
});

/** What `network` allows. A TypeError for a name that is none of the seven. */
export function rulesOf(network: Network): ChannelRules {
  if (!Object.hasOwn(ALL, network)) throw new TypeError(`No network ${String(network)}`);
  return ALL[network];
}
