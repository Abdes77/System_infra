// A file of leads as TikTok writes it. It loads nothing of the package: `files-work.test.ts` must
// start its counter before the parser is loaded.

export const OWN =
  'lead id,created_time,ad_id,ad_name,adgroup_id,adgroup_name,campaign_id,campaign_name,form_id,form_name';
export const HEAD = `${OWN},Full name,E-mail,Message\n`;
export const lineOf = (i: number, name = 'Ingrid Berg') =>
  `${7_580_000_000_000_000_000n + BigInt(i)},2026-12-20 12:18:11(UTC+00:00),1790000000000001,Ad,` +
  `1790000000000002,Group,1790000000000003,Winter,6856667798307864597,Quote,${name},` +
  `ingrid${i}@example.com,"Please call, ""soon"""\n`;

/** A file of leads of `size` characters. */
export function rows(size: number): string {
  const lines = [HEAD];
  for (let i = 0, length = HEAD.length; length < size - 300; i++) {
    const line = lineOf(i);
    lines.push(line);
    length += line.length;
  }
  return lines.join('');
}
