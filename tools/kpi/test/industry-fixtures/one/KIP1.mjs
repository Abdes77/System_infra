// One figure; the answer is the file answer.json of the root the test made.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const id = 'KIP1';
export const track = 'TIP1';
export const title = 'Broken packs';
export const figures = [{ key: 'accepted', says: 'broken packs accepted', atMost: 0 }];
export async function measure({ root }) {
  return JSON.parse(readFileSync(join(root, 'answer.json'), 'utf8'));
}
