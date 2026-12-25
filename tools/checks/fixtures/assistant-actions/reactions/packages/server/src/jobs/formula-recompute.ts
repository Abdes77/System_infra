// A file of the list with one reader more than the list says; its no is a function of its own.
import { onEvent } from '@erp/jobs';
import { registerRecordReaction } from '../assistant/reactions.ts';

const nothing = async () => {
  return false;
};
registerRecordReaction('formula.recompute', nothing);
onEvent('formula.values.changed', recompute);
onEvent('record.*', recompute);
onEvent('record.*', mail);
