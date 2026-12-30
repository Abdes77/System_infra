// Three figures, one of each kind of target; the answer is answer.json of the root.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const id = 'KIP3';
export const track = 'TIP8';
export const title = 'Layers';
export const figures = [
  { key: 'read', says: 'pictures read', atLeast: 95, unit: '%' },
  { key: 'wrong', says: 'read wrongly', atMost: 0 },
  { key: 'uses', says: 'uses of the link', exactly: 50 },
];
export async function measure({ root, quick, log }) {
  log(quick ? 'a small run' : 'a full run');
  return JSON.parse(readFileSync(join(root, 'answer.json'), 'utf8'));
}
