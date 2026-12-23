// Q41.1586: what LinkedIn's binding needs beyond the shared contract. These stand beside `wire`, so
// the contract, `wire.operations` and `accountOf` stay as they are.
import { deleteDraft } from './drafts.ts';
import { setGroupTotal } from './group-budget.ts';
import { pageNames } from './identities.ts';
import { imageState } from './images.ts';
import { readState, setRun } from './run.ts';
import { tieConversion } from './tie.ts';

export const linkedinAds = Object.freeze({
  readState,
  setRun,
  setGroupTotal,
  deleteDraft,
  imageState,
  tieConversion,
  pageNames,
});
