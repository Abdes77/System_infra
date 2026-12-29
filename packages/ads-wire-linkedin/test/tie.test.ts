// @vitest-environment node
// Q41.1586 and Q41.1597: what the fixtures of `tieConversion` do not show.
import { describe, expect, it } from 'vitest';
import { LINKEDIN_NOTES, linkedinAds, wire } from '../src/index.ts';
import { BASE_CONTEXT } from './fixtures.ts';

const { tieConversion } = linkedinAds;
const TIE = { adGroupId: '337643194', conversionId: '70203' };
const answer = (status: number) => ({
  status,
  headers: {},
  body: new Uint8Array(),
});

describe('tieConversion', () => {
  it('names the same two ids in the path and in the body', () => {
    const request = tieConversion.build(BASE_CONTEXT, TIE);
    const path = decodeURIComponent(new URL(request.url).pathname);
    const [, campaign, conversion] =
      /^\/rest\/campaignConversions\/\(campaign:(.+),conversion:(.+)\)$/.exec(path) ?? [];
    expect(campaign).toBe(`urn:li:sponsoredCampaign:${TIE.adGroupId}`);
    expect(conversion).toBe(`urn:lla:llaPartnerConversion:${TIE.conversionId}`);
    expect(JSON.parse(String(request.body))).toStrictEqual({
      campaign,
      conversion,
    });
    expect(request.method).toBe('PUT');
  });

  it.each(['', '1),(2', 'urn:li:sponsoredCampaign:1', null, undefined])(
    'refuses the id %s, on either side',
    (id) => {
      for (const member of ['adGroupId', 'conversionId']) {
        const input = { ...TIE, [member]: id as string };
        expect(() => tieConversion.build(BASE_CONTEXT, input)).toThrow(TypeError);
      }
    },
  );

  it('gives the id of the LinkedIn campaign at 204 alone', () => {
    for (let status = 100; status < 600; status += 1) {
      const parsed = tieConversion.parse(BASE_CONTEXT, TIE, answer(status));
      if (status === 204) {
        expect(parsed).toStrictEqual({
          ok: true,
          value: { id: TIE.adGroupId },
        });
      } else expect(parsed.ok, `${status}`).toBe(false);
    }
  });

  it('names no account, and has a note that confirms nothing', () => {
    expect(wire.accountOf(tieConversion.build(BASE_CONTEXT, TIE))).toBeNull();
    expect(LINKEDIN_NOTES.tieConversion?.confirmed).toBe(false);
  });
});
