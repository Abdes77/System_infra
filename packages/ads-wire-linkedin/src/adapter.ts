// The object `wire`: the parts that exist, checked by a type and not by stand-ins. An operation
// is added here when it is built.
import { accountOf } from './account-of.ts';
import { getAccount, listAccounts } from './accounts.ts';
import { createAd } from './ads.ts';
import { constants } from './constants.ts';
import { createAdGroup, createCampaign } from './create.ts';
import { listIdentities } from './identities.ts';
import { startImageUpload, uploadImage } from './images.ts';
import { findByMarker, getObject, listObjects } from './objects.ts';
import { findTargets } from './targeting.ts';
import type { AdsWire, WireManager, WireOperations } from './wire.ts';

type Unfinished = Partial<Omit<AdsWire, 'operations' | 'manager'>> & {
  operations: Partial<WireOperations>;
  manager: Partial<WireManager> | null;
};

export const wire = {
  ...constants,
  operations: {
    listAccounts,
    getAccount,
    listIdentities,
    listObjects,
    getObject,
    findByMarker,
    findTargets,
    createCampaign,
    createAdGroup,
    createAd,
    startImageUpload,
    uploadImage,
  },
  manager: null,
  leadHook: null,
  accountOf,
} satisfies Unfinished;
