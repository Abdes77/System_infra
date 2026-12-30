// The word a pretended network refuses with, as the error Meta answers in its place ("Error codes" of
// docs/research/posting-meta.md). A refusal without a code of its own there is 100, "Invalid parameter".
import { invalid, Refused } from './form.ts';

type Code = readonly [code: number, subcode?: number];

const BOTH: Readonly<Record<string, Code>> = {
  signed_out: [190],
  // His token lives and has no right here.
  foreign_account: [100, 33],
  already_public: [100, 33],
  unknown_post: [100, 33],
  unknown_comment: [100, 33],
  unknown_draft: [24, 2207008],
  draft_gone: [-2, 2207020],
  not_ready: [9007, 2207027],
  link_address: [1609005],
};
const FACEBOOK: Readonly<Record<string, Code>> = {
  quota: [613],
  file_format: [324],
  file_too_large: [324],
  file_address: [324],
};
const REEL: Readonly<Record<string, Code>> = {
  file_format: [352],
  file_address: [389],
  file_ratio: [1363040],
  file_side_too_short: [1363127],
  file_too_short: [1363128],
  file_too_long: [1363128],
};
const INSTAGRAM: Readonly<Record<string, Code>> = {
  quota: [9, 2207042],
  file_address: [9004, 2207052],
  file_format: [36001, 2207005],
  file_too_large: [36000, 2207004],
  file_ratio: [36003, 2207009],
  files_too_many: [100, 2207028],
  text_too_long: [36004, 2207010],
  mentions: [100, 2207040],
};

export type Kind = 'facebook' | 'reel' | 'instagram';
export function refusalOf(word: string, kind: Kind): Refused {
  const own = { facebook: FACEBOOK, reel: { ...FACEBOOK, ...REEL }, instagram: INSTAGRAM }[kind];
  const code = own[word] ?? BOTH[word];
  return code === undefined ? invalid() : new Refused(...code);
}
