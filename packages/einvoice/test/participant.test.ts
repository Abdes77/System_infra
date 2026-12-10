import { describe, expect, it } from 'vitest';
import { parseParticipantId, participantOf } from '../src/index.ts';
import { EAS_CODES } from '../src/participant.ts';

const P = (scheme: string, id: string) => ({ scheme, id });

describe('EAS_CODES', () => {
  it('is frozen and has the main codes', () => {
    expect(Object.isFrozen(EAS_CODES)).toBe(true);
    for (const c of ['0007', '0088', '0184', '0192', '0208', '9930', '9955']) {
      expect(EAS_CODES).toContain(c);
    }
  });
});

describe('parseParticipantId', () => {
  it.each([
    ['0007:5560360793', P('0007', '5560360793')],
    [' iso6523-actorid-upis::0007:5560360793 ', P('0007', '5560360793')],
    ['ISO6523-ACTORID-UPIS::0192:923609016', P('0192', '923609016')],
    ['0192:999999999', P('0192', '999999999')],
    ['9955:SE556036079301', P('9955', 'SE556036079301')],
    ['0184:12345678', P('0184', '12345678')],
    ['0184:DK12345678', P('0184', 'DK12345678')],
    ['0208:0123456749', P('0208', '0123456749')],
    ['0088:7300010000001', P('0088', '7300010000001')],
    ['9930:DE123456789', P('9930', 'DE123456789')],
  ])('accepts %s', (text, want) => {
    expect(parseParticipantId(text)).toEqual(want);
  });

  it.each([
    '',
    '0007',
    '0007:',
    ':5560360793',
    '07:5560360793',
    '1234:5560360793',
    '0007:5560360794',
    '0007:556036079',
    '0007:556036-0793',
    '0007:55603607930',
    '0192:92360901',
    '0192:923609017',
    '0088:7300010000002',
    '0208:0123456748',
    '0184:1234567',
    '9955:SE556036079302',
    '9955:SE556036079401',
    '9955:556036079301',
    '0007:5560360793 x',
    'abcd:1',
    `9930:${'A'.repeat(51)}`,
    '9930:a\u0007b',
  ])('refuses %j', (text) => {
    expect(parseParticipantId(text)).toBeNull();
  });

  it('never throws on non-strings', () => {
    for (const v of [null, undefined, 5, {}]) {
      expect(parseParticipantId(v as unknown as string)).toBeNull();
    }
  });

  it('accepts 50 characters of an unchecked scheme', () => {
    expect(parseParticipantId(`9930:${'A'.repeat(50)}`)).not.toBeNull();
  });
});

describe('participantOf', () => {
  it('Sweden', () => {
    expect(participantOf('SE', '556036-0793', null)).toEqual(P('0007', '5560360793'));
    expect(participantOf('SE', null, 'se 556036079301')).toEqual(P('0007', '5560360793'));
    expect(participantOf('SE', null, '5560360793')).toEqual(P('0007', '5560360793'));
    // A Swedish VAT number with its prefix ends in 01 (brief: SE + ten digits + 01).
    expect(participantOf('SE', null, 'SE5560360793')).toBeNull();
    expect(participantOf('SE', null, '556036079301')).toBeNull();
    expect(participantOf('SE', null, 'SE556036079401')).toBeNull();
    expect(participantOf('SE', '5560360794', null)).toBeNull();
    expect(participantOf('SE', '5560360794', 'SE556036079301')).toEqual(P('0007', '5560360793'));
  });
  it('Norway', () => {
    expect(participantOf('NO', '923 609 016', null)).toEqual(P('0192', '923609016'));
    expect(participantOf('NO', '923 609 017', null)).toBeNull();
    expect(participantOf('NO', null, 'NO923609016MVA')).toEqual(P('0192', '923609016'));
    expect(participantOf('NO', null, 'no 923609016')).toEqual(P('0192', '923609016'));
    expect(participantOf('NO', null, '923609016')).toEqual(P('0192', '923609016'));
    expect(participantOf('NO', null, 'NO923609017MVA')).toBeNull();
    expect(participantOf('NO', '923609017', 'NO923609016MVA')).toEqual(P('0192', '923609016'));
  });
  it('Denmark', () => {
    expect(participantOf('DK', '12345678', null)).toEqual(P('0184', '12345678'));
    expect(participantOf('DK', null, 'DK12345678')).toEqual(P('0184', '12345678'));
    expect(participantOf('DK', '1234567', 'DK12345678')).toEqual(P('0184', '12345678'));
    expect(participantOf('DK', null, '12345678')).toEqual(P('0184', '12345678'));
    expect(participantOf('DK', null, 'DK1234567')).toBeNull();
  });
  it('Belgium', () => {
    expect(participantOf('BE', '0123.456.749', null)).toEqual(P('0208', '0123456749'));
    expect(participantOf('BE', '0123.456.748', null)).toBeNull();
    expect(participantOf('BE', null, 'BE0123456749')).toEqual(P('0208', '0123456749'));
    expect(participantOf('BE', null, '0123456749')).toEqual(P('0208', '0123456749'));
    expect(participantOf('BE', null, 'BE0123456748')).toBeNull();
    expect(participantOf('BE', '0123.456.748', 'be 0123456749')).toEqual(P('0208', '0123456749'));
  });
  it('gives null for other countries and missing numbers', () => {
    expect(participantOf('DE', 'HRB 1234', 'DE123456789')).toBeNull();
    expect(participantOf('se', '5560360793', null)).toBeNull();
    expect(participantOf('SE', null, null)).toBeNull();
    expect(participantOf('SE', null, 'NO923609016')).toBeNull();
  });
});
