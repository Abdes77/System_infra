import { getAccount, listAccounts, listIdentities } from './accounts.ts';
import { createAdGroup } from './ad-group.ts';
import { createCampaign } from './campaign.ts';
import { readFigures } from './figures.ts';
import { findByMarker, getObject, listObjects } from './objects.ts';
import { findTargets } from './targeting.ts';
import type { WireManager, WireOperations } from './wire.ts';

/** The built operations of an ad account; each operation adds its entry here. */
export const operations: Partial<WireOperations> = {
  listAccounts,
  getAccount,
  listIdentities,
  listObjects,
  getObject,
  findByMarker,
  findTargets,
  readFigures,
  createCampaign,
  createAdGroup,
};

/** The built operations of our manager account. */
export const manager: Partial<WireManager> = {};
