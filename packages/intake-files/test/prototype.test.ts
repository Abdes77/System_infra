// @vitest-environment node
// Reading a hostile file leaves `Object.prototype` as it was: every hostile JSON and vCard case.
import { describe, expect, it } from 'vitest';
import { casesOf, type GroupName } from './cases/index.ts';
import { runCase } from './cases/run.ts';

/** Every member of `Object.prototype` with its value, getter and setter. */
const members = () =>
  Reflect.ownKeys(Object.prototype).map(
    (key) => [key, Object.getOwnPropertyDescriptor(Object.prototype, key)] as const,
  );

describe.each<GroupName>(['json', 'vcard'])('Object.prototype after hostile %s', (group) => {
  it.each(casesOf(group, 'hostile'))('is unchanged: $id', async (c) => {
    if (!('bytes' in c)) throw new Error('a written case has no bytes here');
    const before = members();
    expect(await runCase(c)).toBeNull();
    expect(members()).toStrictEqual(before);
  });
});
