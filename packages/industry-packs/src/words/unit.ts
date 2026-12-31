// The ten words of the part that keeps the unit (design part 48, 10.4), in the neutral words.
import { defineWord } from './define.ts';

export const unitWords = Object.freeze([
  defineWord('unit', {
    en: { one: 'unit', many: 'units', a: 'a unit', the: 'the unit', theMany: 'the units' },
    sv: { one: 'enhet', many: 'enheter', a: 'en enhet', the: 'enheten', theMany: 'enheterna' },
  }),
  defineWord('seller', {
    en: {
      one: 'seller',
      many: 'sellers',
      a: 'a seller',
      the: 'the seller',
      theMany: 'the sellers',
    },
    sv: { one: 'säljare', many: 'säljare', a: 'en säljare', the: 'säljaren', theMany: 'säljarna' },
  }),
  defineWord('buyer', {
    en: { one: 'buyer', many: 'buyers', a: 'a buyer', the: 'the buyer', theMany: 'the buyers' },
    sv: { one: 'köpare', many: 'köpare', a: 'en köpare', the: 'köparen', theMany: 'köparna' },
  }),
  defineWord('owner', {
    en: { one: 'owner', many: 'owners', a: 'an owner', the: 'the owner', theMany: 'the owners' },
    sv: { one: 'ägare', many: 'ägare', a: 'en ägare', the: 'ägaren', theMany: 'ägarna' },
  }),
  defineWord('branch', {
    en: {
      one: 'branch',
      many: 'branches',
      a: 'a branch',
      the: 'the branch',
      theMany: 'the branches',
    },
    sv: { one: 'filial', many: 'filialer', a: 'en filial', the: 'filialen', theMany: 'filialerna' },
  }),
  defineWord('identifier', {
    en: {
      one: 'serial number',
      many: 'serial numbers',
      a: 'a serial number',
      the: 'the serial number',
      theMany: 'the serial numbers',
    },
    sv: {
      one: 'serienummer',
      many: 'serienummer',
      a: 'ett serienummer',
      the: 'serienumret',
      theMany: 'serienumren',
    },
  }),
  defineWord('intake', {
    en: {
      one: 'intake',
      many: 'intakes',
      a: 'an intake',
      the: 'the intake',
      theMany: 'the intakes',
    },
    sv: {
      one: 'inleverans',
      many: 'inleveranser',
      a: 'en inleverans',
      the: 'inleveransen',
      theMany: 'inleveranserna',
    },
  }),
  defineWord('usage', {
    en: { one: 'usage', many: 'usages', a: 'a usage', the: 'the usage', theMany: 'the usages' },
    sv: {
      one: 'användning',
      many: 'användningar',
      a: 'en användning',
      the: 'användningen',
      theMany: 'användningarna',
    },
  }),
  defineWord('price', {
    en: { one: 'price', many: 'prices', a: 'a price', the: 'the price', theMany: 'the prices' },
    sv: { one: 'pris', many: 'priser', a: 'ett pris', the: 'priset', theMany: 'priserna' },
  }),
  defineWord('equipment', {
    en: {
      one: 'equipment',
      many: 'equipment',
      a: 'a piece of equipment',
      the: 'the equipment',
      theMany: 'the equipment',
    },
    sv: {
      one: 'utrustning',
      many: 'utrustningar',
      a: 'en utrustning',
      the: 'utrustningen',
      theMany: 'utrustningarna',
    },
  }),
]);
