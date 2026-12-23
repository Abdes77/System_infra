// Well-formed contents of every part, for the tests, the measurements and the showcase; the
// generator of hostile documents starts from them where a schema has a rule across its fields.
// Invented companies and people. Texts in `en` and `ar`; the test `test/parts/conformance.test.ts`
// says what else a sample must hold.

/** Part key -> contents its schema accepts, at least one with every member filled: one line a part. */
export const SAMPLES: Readonly<Record<string, readonly unknown[]>> = {};

/**
 * Loader key -> values as the server gives them (`PartDef.data`), at least one with every member:
 * one entry a loader. The generator puts hostile texts in place of theirs.
 */
export const DATA_SAMPLES: Readonly<Record<string, readonly unknown[]>> = {
  'profile.current': [
    {
      hours: [
        [{ from: '08:00', to: '17:00' }],
        [{ from: '08:00', to: '17:00' }],
        [
          { from: '08:00', to: '12:00' },
          { from: '13:00', to: '18:00' },
        ],
        [{ from: '08:00', to: '17:00' }],
        [{ from: '08:00', to: '15:00' }],
        [],
        [],
      ],
      phone: '+46 31 390 06 45',
      email: 'new@workshop.example.com',
      address: 'Exempelgatan 14, 411 00 Göteborg',
    },
    { address: 'Exempelgatan 16, 411 00 Göteborg' },
  ],
};
