// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { TeamContent } from '../../src/parts/team/index.tsx';
import { team } from '../../src/parts/team/index.tsx';
import { all, byClass, hrefs, one, words } from '../render/read.ts';
import { both, empties, longest, picture, show } from '../support/part-page.ts';

type Member = TeamContent['members'][0];
const bare: Member = {
  name: 'Nour',
  role: null,
  text: null,
  picture: null,
  phone: null,
  email: null,
};
const rich: Member = {
  name: 'Elin',
  role: both('Gardener', 'بستانية'),
  text: both('Looks after roses.', 'تعتني بالورود.'),
  picture: picture('elin'),
  phone: '+46 31 390 06 21',
  email: 'elin@a.example.com',
};
const content: TeamContent = {
  title: both('Who we are', 'من نحن'),
  intro: both('Two of us.', 'نحن اثنان.'),
  members: [bare, rich],
};

describe.each(team.variants)('%s', (variant) => {
  it('names each person in a heading, with telephone and e-mail as links', () => {
    const { section } = show('team', variant, content);
    expect(all('h3', section).map(words)).toEqual(['Nour', 'Elin']);
    expect(hrefs(section)).toEqual(['tel:+46313900621', 'mailto:elin@a.example.com']);
    expect(all('a', section).map(words)).toEqual(['+46 31 390 06 21', 'elin@a.example.com']);
  });

  it('has nothing for what is null, and no stand-in for a missing picture', () => {
    const { section } = show('team', variant, { ...content, intro: null, members: [bare] });
    for (const name of ['img', 'svg', 'p', 'a']) expect(all(name, section)).toEqual([]);
    expect(all('ul', section)).toHaveLength(1);
    expect(byClass('pictured', section)).toEqual([]);
    expect(empties(section)).toEqual([]);
  });

  it('holds thirty with the longest texts', () => {
    const [role, text] = [longest(80), longest(400)];
    const name = longest(80).en as string;
    const members = Array.from({ length: 30 }, () => ({ ...rich, name, role, text }));
    const { section } = show('team', variant, { title: longest(120), intro: null, members });
    expect(all('h3', section).map(words)).toEqual(members.map(() => name));
    expect(byClass('role', section).map(words)).toEqual(members.map(() => role.en));
  });

  it('is the same from right to left, numbers still from the left', () => {
    const { section, dir } = show('team', variant, content, 'ar');
    expect(dir).toBe('rtl');
    expect(words(one('h2', section))).toBe('من نحن');
    const ltr = all('bdi', section).filter(({ attribs }) => attribs.dir === 'ltr');
    expect(ltr.map(words)).toEqual(['+46 31 390 06 21', 'elin@a.example.com']);
  });
});

it('asks for small files where the picture is small', () => {
  const [img] = all('img', show('team', 'list', content).section);
  expect(img?.attribs.sizes).toBe('(min-width: 48rem) 11rem, 6rem');
});

it('takes 1 to 30 members', () => {
  const sized = (length: number) =>
    team.schema.safeParse({ ...content, members: Array.from({ length }, () => bare) }).success;
  expect([0, 1, 30, 31].map(sized)).toEqual([false, true, true, false]);
});
