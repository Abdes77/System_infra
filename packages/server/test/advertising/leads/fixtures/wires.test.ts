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

/** The answers that stand neither in `left` nor in the member or name that took them. */
function lost(lead: FixtureLead, out: MappedLead): string[] {
  const members = [out.email, out.postalCode, out.city, out.message];
  const digits = (value: string) => value.replace(/\D/g, '').replace(/^0+/, '');
  return lead.fields
    .filter(({ name, value }) => {
      if (value === '' || members.includes(value) || out.name.includes(value)) return false;
      if (out.left.some((l) => l.name === name && l.value === value)) return false;
      return !(digits(value) !== '' && out.phone?.endsWith(digits(value)));
    })
    .map((field) => field.name);
}

it('finds the leads of the four wires', () => {
  const withLeads = wires.filter((wire) => wire.leads.length > 0).map((wire) => wire.platform);
  expect(withLeads).toEqual(expect.arrayContaining(['google', 'linkedin', 'meta', 'tiktok']));
});

describe.each(wires)('leads of the $platform wire', ({ platform, leads }) => {
  it.each(['US', null])('map with nothing lost, country %s', (country) => {
    for (const { file, lead } of leads) {
      const out = mapLead(platform, lead.fields, { country, unnamed: UNNAMED });
      expect(lost(lead, out), `${file}: ${lead.id}`).toEqual([]);
      expect(out.name, `${file}: ${lead.id}`).not.toBe('');
    }
  });

  // What a person typed under a question that is known by name lands in its member, not beside it.
  it('fill the members of the known questions', () => {
    for (const { file, lead } of leads) {
      const out = mapLead(platform, lead.fields, { country: 'US', unnamed: UNNAMED });
      for (const { name, value } of out.left) {
        expect(/^(full_?name|name|e-?mail)$/i.test(name) && value !== '', `${file}: ${name}`).toBe(
          false,
        );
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
