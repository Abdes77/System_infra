// Every lead the answer fixtures of the wire packages hold must be mapped without an error and keep
// all a person wrote. The files are read as files: the server may not depend on a wire here.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type MappedLead, mapLead } from '../../../../src/advertising/leads/map-fields.ts';
import { type FixtureLead, type LeadPlatform, leadFixtures, UNNAMED } from './read.ts';

const packages = new URL('../../../../../', import.meta.url);

/** The leads of an answer, wherever the file of a wire keeps them; a raw answer has no `fields`. */
function leadsIn(node: unknown): FixtureLead[] {
  if (typeof node !== 'object' || node === null) return [];
  const lead = node as Partial<FixtureLead>;
  if (typeof lead.id === 'string' && Array.isArray(lead.fields)) return [lead as FixtureLead];
  return Object.values(node).flatMap(leadsIn);
}

const wires = readdirSync(packages)
  .filter((name) => name.startsWith('ads-wire-'))
  .flatMap((name) => {
    const folder = new URL(`${name}/test/fixtures/listLeads/`, packages);
    if (!existsSync(folder)) return [];
    const leads = readdirSync(folder)
      .filter((file) => file.startsWith('answer') && file.endsWith('.json'))
      .flatMap((file) => {
        const json: unknown = JSON.parse(readFileSync(new URL(file, folder), 'utf8'));
        return leadsIn(json).map((lead) => ({ file, lead }));
      });
    return [{ platform: name.slice('ads-wire-'.length), leads }];
  });

const digits = (value: string) => value.replace(/\D/g, '');
/** The whole value is written as a number: `7 days` is none. */
const isNumber = (value: string) => /^\+?[\d\s().\-/]+$/.test(value);
const isName = (question: string) => /name|nombre|apellido/i.test(question);

/**
 * The questions whose answer stands nowhere in the result. Each place of the result counts for one
 * answer, so one that only looks like another answer, or like a part of it, is found too.
 */
function lost(fields: FixtureLead['fields'], out: MappedLead): string[] {
  const left = [...out.left];
  const members = [out.email, out.postalCode, out.city, out.message];
  const words = out.name.split(' ');
  let phone = out.phone;
  return fields
    .filter(({ name, value }) => {
      if (value === '') return false;
      const kept = left.findIndex((l) => l.name === name && l.value === value);
      if (kept >= 0) return left.splice(kept, 1).length === 0;
      const member = members.indexOf(value);
      if (member >= 0) return members.splice(member, 1).length === 0;
      if (phone !== null && isNumber(value) && phone.endsWith(digits(value).replace(/^0+/, ''))) {
        phone = null;
        return false;
      }
      return !(isName(name) && value.split(' ').every((word) => words.includes(word)));
    })
    .map((field) => field.name);
}

it('sees an answer that is lost, also one that looks like another', () => {
  const fields = [
    { name: 'full_name', value: 'Jane Example' },
    { name: 'email', value: 'jane@example.com' },
    { name: 'phone_number', value: '+12025550107' },
    { name: 'How soon?', value: '7 days' },
    { name: 'Who may we ask for?', value: 'Jane' },
    { name: 'Which address do you use?', value: 'jane@example.com' },
  ];
  const out = mapLead('google', fields, { country: null, unnamed: UNNAMED });
  expect(lost(fields, out)).toEqual([]);
  expect(lost(fields, { ...out, left: [] })).toEqual(fields.slice(3).map((field) => field.name));
  expect(lost(fields, { ...out, name: UNNAMED, phone: null })).toEqual([
    'full_name',
    'phone_number',
  ]);
});

it('finds the leads of the four wires', () => {
  const withLeads = wires.filter((wire) => wire.leads.length > 0).map((wire) => wire.platform);
  expect(withLeads).toEqual(expect.arrayContaining(['google', 'linkedin', 'meta', 'tiktok']));
});

describe.each(wires)('leads of the $platform wire', ({ platform, leads }) => {
  it.each(['US', null])('map with nothing lost, country %s', (country) => {
    for (const { file, lead } of leads) {
      const out = mapLead(platform, lead.fields, { country, unnamed: UNNAMED });
      expect(lost(lead.fields, out), `${file}: ${lead.id}`).toEqual([]);
      expect(out.name, `${file}: ${lead.id}`).not.toBe('');
    }
  });

  // What a person typed under a question that is known by name lands in its member, not beside it.
  // Not the phone: TikTok's fixture has numbers of an area code that does not exist (555), and what
  // cannot be read as a number stays in `left`.
  it('fill the members of the known questions', () => {
    for (const { file, lead } of leads) {
      const out = mapLead(platform, lead.fields, { country: 'US', unnamed: UNNAMED });
      for (const { name, value } of out.left) {
        expect(
          /^(full_?name|name|e-?mail|postal_code|city|message)$/i.test(name) && value !== '',
          `${file}: ${name}`,
        ).toBe(false);
      }
    }
  });

  // The fixtures of the server are the specification of the mapping: they may not drift from the
  // shape of what the wire hands over.
  it('have the members of the leads in the fixtures here', () => {
    const own = leadFixtures(platform as LeadPlatform);
    for (const { file, lead } of leads) {
      expect(Object.keys(lead).sort(), file).toEqual(Object.keys(own[0]?.lead ?? {}).sort());
    }
  });
});
