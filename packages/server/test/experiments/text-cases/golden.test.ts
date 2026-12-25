// The billing mails and their texts are what they were, byte for byte (golden.ts says how the file
// was written). The first two tests name the mail or the text that differs.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { GOLDEN_FILE, goldenFile, goldenMails, goldenTexts } from './golden.ts';

const stored = readFileSync(GOLDEN_FILE, 'utf8');
const golden = JSON.parse(stored);

test('the billing mails are the stored ones: five kinds, each sent in four ways', async () => {
  const mails = await goldenMails();
  expect(Object.keys(mails)).toHaveLength(20);
  expect(mails).toEqual(golden.mails);
});

test('the texts of billingMail are the stored ones, none missing and none further', () => {
  expect(goldenTexts()).toEqual(golden.texts);
});

test('the file is what is made now, byte for byte, in every run', async () => {
  expect(await goldenFile()).toBe(stored);
  expect(await goldenFile()).toBe(stored);
});
