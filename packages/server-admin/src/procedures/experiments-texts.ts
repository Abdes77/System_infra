// `experiments.texts.*` of the staff API (Q43.601, Q43.604): the groups of mail texts that can be
// tested with their words in use, and whether a wording may be sent. Both need `experiments.read`
// and write nothing. The words are the platform's own: no tenant is opened and none is named.
import { platformApi } from '@erp/db';
import {
  builtInTexts,
  faultsOfTexts,
  marksOf,
  TEXT_GROUPS,
  type TextContent,
  type TextGroup,
  textGroup,
  textInUse,
  textVersion,
} from '@erp/server/experiments';
import { impl } from './base.ts';
import { refuse } from './plans.ts';

/** The keys of a group with their built-in English words and the marks a wording must keep. */
const keysOf = (group: TextGroup) =>
  Object.entries(builtInTexts(group)).map(([key, builtIn]) => ({
    key,
    part: key.slice(key.lastIndexOf('.') + 1),
    builtIn,
    marks: marksOf(builtIn),
  }));

export const experimentsTextsGroups = impl.experiments.texts.groups.handler(async () => {
  const platform = platformApi('admin');
  const groups = await Promise.all(
    TEXT_GROUPS.map(async (group) => ({
      key: group.key,
      inUse: (await textInUse(platform, group.key)) ?? textVersion(group, {}),
      keys: keysOf(group),
    })),
  );
  return { groups };
});

/** The limits of the staff are not asked here: the start of a test does that. */
export const experimentsTextsCheck = impl.experiments.texts.check.handler(({ input, errors }) => {
  const group = textGroup(input.group);
  if (!group) {
    refuse(errors, [{ path: 'group', code: 'unknown_group' }]);
    return { faults: [], version: null };
  }
  const { texts } = input;
  const faults = faultsOfTexts({ group: group.key, texts });
  if (faults.length > 0) return { faults, version: null };
  return { faults: [], version: textVersion(group, texts as TextContent['texts']) };
});
