// The check of a publish (`src/intake/publish-check.ts`, track TIMPL1; docs/design/part-40-changes.md
// L3 to L6): what each of its steps refuses, and KIMP54, that no wrong body gets into a profile:
// 5,000 through the function `publish` calls, and one of each kind through the procedure itself.
import type { ConfigDoc } from '@erp/config';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { type LearnedBody, readLearnedBody } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  goodBody,
  MARK,
  WRONG_KINDS,
  wrongBodies,
} from '../../../server/test/intake/learned/wrong-bodies.ts';
import {
  checkPublish,
  headersToConfirm,
  type PublishToCheck,
} from '../../src/intake/publish-check.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  asMigrator,
  bodyWith,
  forget,
  letters,
  newSignature,
  OFFERS,
  plantedWord,
  plantOffer,
  profilesWith,
  publishTestTemplate,
  rowText,
} from './support.ts';

/** The seed of S01 (`packages/server/test/intake/learned/format.test.ts`). */
const SEED = 40;

type Objects = ConfigDoc['objects'];
const typeObject = (key: string, name: Record<string, string>): Objects[number] => ({
  id: `type-${key}`,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key, ...name }, pluralName: { en: `${key} list` }, storage: 'json' },
});
const fieldObject = (type: string, key: string, name = {}): Objects[number] => ({
  id: `field-${type}-${key}`,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: `type-${type}`, name: { en: key, ...name }, type: 'text', order: 1 },
});
const FIELDS = {
  company: ['name', 'org_no', 'revenue', 'employees', 'founded'],
  contact: ['first_name', 'company', 'owner', 'newsletter', 'tags', 'last_seen'],
};
/** A template that the good body of S01 fits. */
const templateDoc = (): ConfigDoc => ({
  schemaVersion: 2,
  objects: Object.entries(FIELDS).flatMap(([type, keys]) => [
    typeObject(type, {}),
    ...keys.map((key) => fieldObject(type, key)),
  ]),
});

/** What `publish` hands over for a body: right in all but the body. */
function toCheck(body: unknown, doc = templateDoc()): PublishToCheck {
  const good = goodBody();
  return {
    offer: { body, signatures: good.tables.map(({ signature }) => signature), unfamiliar: [] },
    template: { key: good.template, doc },
    confirmHeaders: headersToConfirm([], good, doc),
  };
}
const issuesOf = (input: PublishToCheck) => {
  const checked = checkPublish(input);
  return checked.ok ? [] : checked.issues;
};
const changed = (change: (body: LearnedBody) => void): LearnedBody => {
  const body = goodBody();
  change(body);
  return body;
};
const tableOf = (body: LearnedBody, t = 0) => body.tables[t] as LearnedBody['tables'][number];

describe('the steps of the check', () => {
  it('gives the parsed body of an offer that is right', () => {
    expect(checkPublish(toCheck(goodBody()))).toEqual({ ok: true, body: goodBody() });
  });

  it('the template must be the one the body names', () => {
    const wrong = [{ path: 'body.template', code: 'unknown_template' }];
    expect(issuesOf({ ...toCheck(goodBody()), template: null })).toEqual(wrong);
    const other = { key: 'other', doc: templateDoc() };
    expect(issuesOf({ ...toCheck(goodBody()), template: other })).toEqual(wrong);
  });

  it('every key is a type, or a live field of that very type', () => {
    const body = changed((b) => {
      tableOf(b).match = { by: 'field', fieldKey: 'first_name', also: ['org_no', 'nothing'] };
      const [field] = tableOf(b).fields;
      if (field) field.fieldKey = 'tags';
      tableOf(b, 1).typeKey = 'constructor';
    });
    expect(issuesOf(toCheck(body))).toEqual([
      { path: 'body.tables.0.match.fieldKey', code: 'unknown_field' },
      { path: 'body.tables.0.match.also.1', code: 'unknown_field' },
      { path: 'body.tables.0.fields.0.fieldKey', code: 'unknown_field' },
      { path: 'body.tables.1.typeKey', code: 'unknown_type' },
    ]);
  });

  it('a type or a field that was removed is none, and its key is no familiar word', () => {
    const removed = (id: string): ConfigDoc => ({
      schemaVersion: 2,
      objects: templateDoc().objects.map((object) =>
        object.id === id
          ? ({ id, kind: object.kind, key: object.key, rev: 2, removed: true } as Objects[number])
          : object,
      ),
    });
    expect(issuesOf(toCheck(goodBody(), removed('field-company-revenue')))).toEqual([
      { path: 'body.tables.0.fields.1.fieldKey', code: 'unknown_field' },
    ]);
    expect(issuesOf(toCheck(goodBody(), removed('type-contact')))).toEqual([
      { path: 'body.tables.1.typeKey', code: 'unknown_type' },
    ]);
    // The good body names a column "last seen", familiar only through the field `last_seen`.
    expect(headersToConfirm([], goodBody(), templateDoc())).not.toContain('last seen');
    const without = removed('field-contact-last_seen');
    expect(headersToConfirm([], goodBody(), without)).toContain('last seen');
  });

  it('the signatures of the row are those of the tables, as a set', () => {
    const input = toCheck(goodBody());
    const { signatures } = input.offer;
    const withSignatures = (list: string[]) =>
      issuesOf({ ...input, offer: { ...input.offer, signatures: list } });
    expect(withSignatures([...signatures].reverse())).toEqual([]);
    const wrong = [{ path: 'signatures', code: 'signatures_differ' }];
    expect(withSignatures(signatures.slice(1))).toEqual(wrong);
    expect(withSignatures([...signatures, 'b'.repeat(64)])).toEqual(wrong);
    // Two sheets of one shape have one signature.
    const twice = changed((b) => {
      tableOf(b, 1).signature = tableOf(b).signature;
    });
    const same = toCheck(twice);
    expect(
      issuesOf({ ...same, offer: { ...same.offer, signatures: signatures.slice(0, 1) } }),
    ).toEqual([]);
  });

  it('a text of the list that looks like data refuses, also when it is confirmed', () => {
    const input = toCheck(goodBody());
    const unfamiliar = ['seller code', `${MARK}@example.org`, `${MARK} 12345`];
    const issues = issuesOf({
      ...input,
      offer: { ...input.offer, unfamiliar },
      confirmHeaders: [...input.confirmHeaders, ...unfamiliar],
    });
    expect(issues).toEqual([
      { path: 'unfamiliar.1', code: 'email' },
      { path: 'unfamiliar.2', code: 'digits' },
    ]);
  });

  it('what staff confirm is the joined list, as a set: not one less, not one more', () => {
    const word = plantedWord();
    const listed = plantedWord();
    const body = changed((b) => {
      tableOf(b).sourceId = word;
    });
    const input = toCheck(body);
    input.offer = { ...input.offer, unfamiliar: [listed] };
    const wanted = headersToConfirm([listed], body, templateDoc());
    expect(wanted).toEqual(expect.arrayContaining([word, listed]));
    const confirm = (confirmHeaders: string[]) => issuesOf({ ...input, confirmHeaders });
    expect(confirm([...wanted, ...wanted].reverse())).toEqual([]);
    const less = { path: 'confirmHeaders', code: 'header_not_confirmed' };
    const more = { path: 'confirmHeaders', code: 'header_not_in_offer' };
    for (const header of wanted)
      expect(confirm(wanted.filter((h) => h !== header))).toEqual([less]);
    expect(confirm([...wanted, plantedWord()])).toEqual([more]);
    expect(confirm([...wanted.slice(1), plantedWord()])).toEqual([less, more]);
  });

  it('familiar are the keys of the template and its labels in every language', () => {
    const word = (name: string) => `${name} ${letters()}`;
    const [en, sv, ar, plural, field] = ['en', 'sv', 'ar', 'plural', 'field'].map(word);
    const typeKey = `type_${letters()}`;
    const fieldKey = `field_${letters()}`;
    const type = typeObject(typeKey, { en: String(en), sv: String(sv), ar: String(ar) });
    Object.assign(type.body as object, { pluralName: { en: 'x', sv: plural } });
    const doc: ConfigDoc = {
      schemaVersion: 2,
      objects: [
        ...templateDoc().objects,
        type,
        fieldObject(typeKey, fieldKey, { sv: String(field) }),
      ],
    };
    const from = [en, sv, ar, plural, field, typeKey, fieldKey].map((header) =>
      String(header).replaceAll('_', ' '),
    );
    const body = goodBody();
    // `goodBody` has an unfamiliar header there, which each word replaces.
    delete tableOf(body).sourceId;
    const before = headersToConfirm([], body, doc);
    for (const header of from) {
      tableOf(body).sourceId = header;
      expect(headersToConfirm([], body, templateDoc()), header).toContain(header);
      expect(headersToConfirm([], body, doc), header).toEqual(before);
    }
  });
});

describe('no wrong body gets into a profile', () => {
  it('KIMP54: 5,000 wrong bodies are refused by the check, each for its format', () => {
    // The rest of what is handed over is right: only the body is wrong.
    const right = toCheck(goodBody());
    expect(checkPublish(right).ok).toBe(true);
    const bodies = wrongBodies(SEED, 5000);
    expect(new Set(bodies.map(({ kind }) => kind))).toEqual(new Set(WRONG_KINDS));
    const failures: string[] = [];
    for (const { kind, body } of bodies) {
      const checked = checkPublish({ ...right, offer: { ...right.offer, body } });
      if (checked.ok) failures.push(`${kind} was accepted`);
      // Not by a later step: a key the template does not have is an issue in the body, too.
      else if (
        !checked.issues.every(
          ({ path, code }) => /^body(?:\.|$)/.test(path) && !code.startsWith('unknown_'),
        )
      ) {
        failures.push(`${kind} was refused for something else`);
      } else if (JSON.stringify(checked.issues).includes(MARK)) {
        failures.push(`${kind}: an issue repeats the text`);
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  describe('through staff.intakeProfiles.publish', () => {
    const RUN = letters();
    const staff = staffApp();
    let owner: StaffTestSession;
    let tenantId: string;

    beforeAll(async () => {
      owner = await signInStaff('owner');
      ({ tenantId } = await createTestTenant());
    });
    afterAll(() => forget([tenantId], RUN));

    const plant = (body: unknown, signature: string, unfamiliar: string[] = []) =>
      plantOffer({ tenantId, offeredBy: newId(), signatures: [signature], body, unfamiliar });
    const publish = (offerId: string, confirmHeaders: string[]) =>
      staff.call(
        'staff.intakeProfiles.publish',
        { offerId, name: `Known system ${RUN}`, confirmHeaders },
        owner.cookie,
      );

    it('KIMP54: one body of every kind the table can hold is refused by the procedure', async () => {
      const template = await publishTestTemplate();
      const signature = newSignature();
      const word = plantedWord();
      const good = await publish(await plant(bodyWith(word, signature, template), signature), [
        word,
      ]);
      expect(good.status, JSON.stringify(good.data)).toBe(200);

      const kinds = wrongBodies(SEED, WRONG_KINDS.length);
      // The table itself refuses these two: a body above its size, and what is no object.
      const notHeld = ['too_many_bytes', 'not_an_object'];
      let sent = 0;
      for (const { kind, body } of kinds) {
        const own = newSignature();
        if (notHeld.includes(kind)) {
          await expect(plant(body, own), kind).rejects.toThrow();
          continue;
        }
        const id = await plant(body, own);
        const before = await rowText(OFFERS, id);
        const res = await publish(id, []);
        // As the check reads it from the row, member by member.
        const read = readLearnedBody(JSON.parse(JSON.stringify(body)));
        const issues = read.ok
          ? []
          : read.issues.map(({ path, code }) => ({ path: path ? `body.${path}` : 'body', code }));
        expect(issues.length, kind).toBeGreaterThan(0);
        expect(res, kind).toMatchObject({ status: 422, data: { code: 'VALIDATION' } });
        const { data } = res.data as { data: { issues: { path: string; code: string }[] } };
        const sorted = (list: typeof issues) => list.map((i) => `${i.path} ${i.code}`).sort();
        expect(sorted(data.issues), kind).toEqual(sorted(issues));
        expect(JSON.stringify(res.data), kind).not.toContain(MARK);
        expect(await rowText(OFFERS, id), kind).toBe(before);
        expect(await profilesWith([own]), kind).toEqual([]);
        sent++;
      }
      expect(sent).toBe(WRONG_KINDS.length - notHeld.length);
      // The good one is the only change this member of staff made.
      const rows = await asMigrator(
        `select action from platform.staff_audit
          where staff_id = $1::uuid and action like 'staff.intakeProfiles.%'`,
        [owner.staffId],
      );
      expect(rows).toHaveLength(1);
    }, 60_000);
  });
});
