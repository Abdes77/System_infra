// `parseModule`, `parseBaseManifest` and `adminsRoleFaults` (design part 48, 10.3; Q48.802,
// Q48.812), on the two sample modules and on copies with one thing changed.
import { packObjects } from '@erp/industry-packs';
import { sampleModules, samplePack } from '@erp/industry-packs/testing';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ConfigDoc, ConfigLayer } from '../../src/contract.ts';
import { stackIssues } from '../../src/format/index.ts';
import {
  adminsRoleFaults,
  MODULE_FAULT_CODES,
  type ModuleFaultCode,
  type ModuleRefs,
  parseBaseManifest,
  parseModule,
} from '../../src/module-file.ts';
import {
  changedSample,
  parsed,
  type Sample,
  type SampleName,
  sampleModule,
  sampleRaw,
  sampleRefs,
} from './support.ts';

// biome-ignore lint/suspicious/noExplicitAny: a test reaches into any JSON to change it.
type Json = Record<string, any>;

const faultsOf = (sample: Sample, refs: ModuleRefs = sampleRefs) => {
  const result = parseModule(sample, refs);
  return 'faults' in result ? result.faults : [];
};
const codesOf = (sample: Sample, refs?: ModuleRefs) => faultsOf(sample, refs).map((f) => f.code);
const change = (name: SampleName, fn: (s: Sample) => void) => changedSample(name, fn);
const byKey = (s: Sample, key: string): Json => {
  const found = s.objects.find((o) => o.key === key);
  if (!found) throw new Error(`no object ${key}`);
  return found as Json;
};
const bodyOf = (s: Sample, key: string): Json => byKey(s, key).body;
const idOf = (s: Sample, key: string): string => byKey(s, key).id;
const fileOf = (s: Sample) => s.file as Json;

const NEW_ID = '0190f480-0000-7000-8000-000000000999';
const word = '$t(words:unit.many)';

/** The base's side of a manifest test: one workflow and one role with a rule. */
const BASE = {
  workflow: '0190f480-0000-7000-8000-000000000901',
  role: '0190f480-0000-7000-8000-000000000902',
  type: '0190f480-0000-7000-8000-000000000903',
};
const baseDoc = {
  schemaVersion: 2,
  objects: [
    { id: BASE.workflow, kind: 'workflow', key: 'move', rev: 1, body: {} },
    { id: BASE.role, kind: 'role', key: 'seller', rev: 1, body: { rules: { [BASE.type]: {} } } },
  ],
};

describe('sound samples', () => {
  it('sound: alpha parses without a fault and holds words', () => {
    const { module, doc, words } = parsed('alpha');
    expect(module.key).toBe('alpha');
    expect(words).toBe(true);
    for (const o of doc.objects) if (o.kind === 'role') expect((o as Json).body.grants).toEqual({});
    expect(sampleRaw('alpha').manifest).toMatchObject({ words: true, rank: 11 });
  });

  it('sound: beta parses without a fault and holds no words', () => {
    const { module, words } = parsed('beta');
    expect(module.requires).toEqual({ alpha: 1 });
    expect(module.tables).toEqual(['rt_sample']);
    expect(words).toBe(false);
  });

  it("sound: beta with alpha's list of requires has no circle", () => {
    const refs = { ...sampleRefs, requires: { alpha: {}, beta: { alpha: 1 } } };
    expect(faultsOf(sampleModule('beta'), refs)).toEqual([]);
    expect(faultsOf(sampleModule('alpha'), refs)).toEqual([]);
  });

  it('sound: a base manifest names a workflow and one rule of a role', () => {
    const when = { [BASE.workflow]: ['beta'], [`${BASE.role}:${BASE.type}`]: ['alpha', 'beta'] };
    const file = { id: NEW_ID, key: 'crm', name: 'CRM', when };
    expect(parseBaseManifest(file, baseDoc)).toEqual({ manifest: { when, words: false } });
    expect(parseBaseManifest({ key: 'crm' }, baseDoc)).toEqual({
      manifest: { when: {}, words: false },
    });
  });

  it('each sample alone names only missing references that its when or requires explains', () => {
    const issues = (name: SampleName) => {
      const { doc, module } = parsed(name);
      const layer: ConfigLayer = { templateId: module.id, version: 1, doc };
      return stackIssues({ layers: [layer], doc: { schemaVersion: 2, objects: [] } as ConfigDoc });
    };
    const alpha = sampleModule('alpha');
    // The page: its button under `when: beta` creates a record of a type of beta. The clerk's
    // role: its rule for that type, which composing leaves out while beta is not there.
    expect(issues('alpha')).toEqual(
      [idOf(alpha, 'alpha_units'), idOf(alpha, 'alpha_clerk')]
        .sort()
        .map((id) => ({ path: `objects.${id}`, code: 'missing_ref' })),
    );
    // Beta needs alpha: its reference field points at alpha's type. A reference field whose type
    // is not there is named `invalid_target` by the stack.
    const beta = sampleModule('beta');
    expect(issues('beta')).toEqual([
      { path: `objects.${idOf(beta, 'beta_reference')}`, code: 'invalid_target' },
    ]);
  });

  it('the two samples together are sound', () => {
    const layers = (['alpha', 'beta'] as const).map((n) => {
      const { module, doc } = parsed(n);
      return { templateId: module.id, version: 1, doc };
    });
    expect(stackIssues({ layers, doc: { schemaVersion: 2, objects: [] } })).toEqual([]);
  });

  it("alpha takes the fields of the sample pack on its type, the work order's stay out", () => {
    const { module } = parsed('alpha');
    const [unit] = sampleModules();
    if (!unit) throw new Error('no module of the pack');
    const fields = packObjects(samplePack(), [
      { ...unit, types: module.types, extensible: module.extensible },
    ]);
    expect(fields.map((f) => f.key)).toEqual(['sam_power', 'sam_supply', 'sam_remark']);
  });
});

/** One refusal: the change to a sample and the fault it must give. */
const refused = (
  title: string,
  name: SampleName,
  fn: (s: Sample) => void,
  code: ModuleFaultCode,
  path?: (s: Sample) => string,
  refs?: ModuleRefs,
) => ({ title, name, fn, code, path, refs });

const CASES = [
  refused(
    'unknown_member: a member the schema has not',
    'alpha',
    (s) => {
      fileOf(s).extra = 1;
      fileOf(s).roles[0].note = 1;
    },
    'unknown_member',
    () => 'file.extra',
  ),
  refused(
    'invalid_shape: a member of the wrong type',
    'alpha',
    (s) => {
      fileOf(s).rank = '11';
    },
    'invalid_shape',
    () => 'file.rank',
  ),
  refused(
    'invalid_object: an object parseConfigDoc refuses',
    'alpha',
    (s) => {
      bodyOf(s, 'alpha_title').type = 'nothing';
    },
    'invalid_object',
    (s) => `objects.${idOf(s, 'alpha_title')}`,
  ),
  refused(
    'rank_changed: another rank than the list says',
    'alpha',
    (s) => {
      fileOf(s).rank = 13;
    },
    'rank_changed',
  ),
  refused(
    'duplicate_rank: the list gives the rank twice',
    'alpha',
    () => {},
    'duplicate_rank',
    undefined,
    { ...sampleRefs, ranks: { alpha: 11, beta: 12, gamma: 11 } },
  ),
  refused(
    'unknown_feature: a key there is not',
    'alpha',
    (s) => {
      fileOf(s).features = ['core', 'alpha.nothing'];
    },
    'unknown_feature',
    () => 'file.features.1',
  ),
  refused(
    'unknown_table: a table there is not',
    'beta',
    (s) => {
      fileOf(s).tables = ['rt_nothing'];
    },
    'unknown_table',
  ),
  refused(
    'unknown_table: a name with a quote',
    'beta',
    (s) => {
      fileOf(s).tables = ['rt_sample"; drop table x; --'];
    },
    'unknown_table',
    undefined,
    {
      ...sampleRefs,
      tables: ['rt_sample"; drop table x; --'],
    },
  ),
  refused(
    'missing_ref: when names no object',
    'alpha',
    (s) => {
      fileOf(s).when[NEW_ID] = ['beta'];
    },
    'missing_ref',
    () => `file.when.${NEW_ID}`,
  ),
  refused(
    'missing_ref: a role object without its entry',
    'alpha',
    (s) => {
      fileOf(s).roles.pop();
    },
    'missing_ref',
    (s) => `objects.${idOf(s, 'alpha_clerk')}`,
  ),
  refused(
    'missing_ref: an entry without its role object',
    'alpha',
    (s) => {
      s.objects = s.objects.filter((o) => o.key !== 'alpha_clerk');
    },
    'missing_ref',
    () => 'file.roles.1',
  ),
  refused(
    'missing_ref: extensible names no field of the type',
    'alpha',
    (s) => {
      fileOf(s).extensible.unit.class = 'alpha_nothing';
    },
    'missing_ref',
    () => 'file.extensible.unit.class',
  ),
  refused(
    'unknown_list: a list no pack has',
    'alpha',
    (s) => {
      const [field] = Object.keys(fileOf(s).options);
      fileOf(s).options[field as string] = 'unit.colours';
    },
    'unknown_list',
  ),
  refused(
    'invalid_options: a field that is no choice',
    'alpha',
    (s) => {
      fileOf(s).options[idOf(s, 'alpha_title')] = 'unit.classes';
    },
    'invalid_options',
    (s) => `file.options.${idOf(s, 'alpha_title')}`,
  ),
  refused(
    'circular: requires that come back',
    'alpha',
    (s) => {
      fileOf(s).requires = { beta: 1 };
    },
    'circular',
  ),
  refused(
    'invalid_base: an object with base',
    'alpha',
    (s) => {
      byKey(s, 'alpha_title').base = { layer: NEW_ID, rev: 1 };
    },
    'invalid_base',
    (s) => `objects.${idOf(s, 'alpha_title')}`,
  ),
  refused(
    'reserved_key: a key of the tenant',
    'alpha',
    (s) => {
      byKey(s, 'alpha_title').key = 'x_title';
    },
    'reserved_key',
  ),
  refused(
    'role_grant: grants in the file, even none',
    'alpha',
    (s) => {
      bodyOf(s, 'alpha_clerk').grants = {};
    },
    'role_grant',
    (s) => `objects.${idOf(s, 'alpha_clerk')}.body.grants`,
  ),
  refused(
    'foreign_type: an admins rule for a type of another module',
    'alpha',
    (s) => {
      bodyOf(s, 'alpha_admin').rules[NEW_ID] = { read: { allow: true } };
    },
    'foreign_type',
  ),
  refused(
    'foreign_type: a tag no own field carries',
    'alpha',
    (s) => {
      bodyOf(s, 'alpha_admin').tagRules = { nobody: 'hidden' };
    },
    'foreign_type',
    (s) => `objects.${idOf(s, 'alpha_admin')}.body.tagRules.nobody`,
  ),
  refused(
    'audience_mismatch: a portal role without the audience',
    'beta',
    (s) => {
      delete bodyOf(s, 'beta_portal').audience;
    },
    'audience_mismatch',
  ),
  refused(
    'audience_mismatch: the audience on a role that is not for the portal',
    'beta',
    (s) => {
      bodyOf(s, 'beta_admin').audience = 'portal';
    },
    'audience_mismatch',
    (s) => `objects.${idOf(s, 'beta_admin')}`,
  ),
  refused(
    'portal_rule_open: a rule that is not tied',
    'beta',
    (s) => {
      bodyOf(s, 'beta_portal').rules[idOf(s, 'beta_job')].read = { allow: true };
    },
    'portal_rule_open',
  ),
  refused(
    'word_out_of_place: a word in a number pattern',
    'alpha',
    (s) => {
      bodyOf(s, 'alpha_title').autoNumber = { pattern: word };
    },
    'word_out_of_place',
  ),
  refused(
    'unknown_word: a word there is not',
    'alpha',
    (s) => {
      bodyOf(s, 'alpha_title').name = { en: '$t(words:nothing.one)' };
    },
    'unknown_word',
    (s) => `objects.${idOf(s, 'alpha_title')}.body.name.en`,
  ),
  refused(
    'too_long: a name too long once the word is in',
    'alpha',
    (s) => {
      bodyOf(s, 'alpha_title').name = { en: `${'a'.repeat(161)}${word}` };
    },
    'too_long',
  ),
];

describe('refusals', () => {
  it.each(CASES)('refused: $title', ({ name, fn, code, path, refs }) => {
    const sample = change(name, fn);
    const faults = faultsOf(sample, refs);
    expect(faults.map((f) => f.code)).toContain(code);
    if (path) expect(faults).toContainEqual(expect.objectContaining({ path: path(sample), code }));
  });

  it('every code has a case', () => {
    const used = new Set(CASES.map((c) => c.code));
    expect(MODULE_FAULT_CODES.filter((c) => !used.has(c))).toEqual([]);
    expect(MODULE_FAULT_CODES).toHaveLength(20);
  });

  it('answers all faults at once, sorted by path', () => {
    const sample = change('alpha', (s) => {
      fileOf(s).rank = 13;
      fileOf(s).extra = true;
      byKey(s, 'alpha_title').key = 'x_title';
    });
    const faults = faultsOf(sample);
    expect(faults.map((f) => f.code).sort()).toEqual([
      'rank_changed',
      'reserved_key',
      'unknown_member',
    ]);
    expect(faults.map((f) => f.path)).toEqual(faults.map((f) => f.path).sort());
  });

  it('answers every code parseConfigDoc refuses one object with', () => {
    const sample = change('alpha', (s) => {
      byKey(s, 'alpha_title').rev = 0;
      byKey(s, 'alpha_title').key = 'Not a key';
    });
    const path = `objects.${(sample.objects.find((o) => o.key === 'Not a key') as Json).id}`;
    expect(faultsOf(sample)).toEqual([
      { path, code: 'invalid_object', message: 'invalid_key' },
      { path, code: 'invalid_object', message: 'invalid_shape' },
    ]);
  });

  it('a member __proto__ of a map is refused, not dropped', () => {
    const proto = (value: unknown) => JSON.parse(`{"__proto__":${JSON.stringify(value)}}`);
    for (const [member, value] of Object.entries({
      requires: 1,
      when: ['beta'],
      types: 'other',
      options: 'unit.classes',
      extensible: { class: null },
    })) {
      const sample = change('alpha', (s) => {
        const map = proto(value);
        for (const [k, v] of Object.entries(fileOf(s)[member])) map[k] = v;
        fileOf(s)[member] = map;
      });
      expect(faultsOf(sample)).toEqual([
        { path: `file.${member}.__proto__`, code: 'invalid_shape' },
      ]);
    }
    expect(parseBaseManifest({ when: proto(['beta']) }, baseDoc)).toEqual({
      faults: [{ path: 'file.when.__proto__', code: 'invalid_shape' }],
    });
  });

  it('a module that requires itself, and a choice without options of its own', () => {
    const itself = change('alpha', (s) => {
      fileOf(s).requires = { alpha: 1 };
    });
    expect(faultsOf(itself)).toEqual([{ path: 'file.requires', code: 'circular' }]);
    for (const options of [undefined, []]) {
      const bare = change('alpha', (s) => {
        bodyOf(s, 'alpha_class').options = options;
        if (!options) delete bodyOf(s, 'alpha_class').options;
      });
      expect(faultsOf(bare)).toEqual([
        { path: `file.options.${idOf(bare, 'alpha_class')}`, code: 'invalid_options' },
      ]);
    }
  });
});

describe('portal rules', () => {
  const jobRef = () => ({ field: idOf(sampleModule('beta'), 'beta_reference') });
  const textRef = () => ({ field: idOf(sampleModule('beta'), 'beta_text') });
  const record = { var: 'user.portalRecord' };
  const eq = () => ({ op: 'eq', left: jobRef(), right: record });
  const textIsEmpty = () => ({ op: 'empty', arg: textRef() });
  const when = (root: unknown) => ({ allow: true, when: { v: 1, root } });
  /** Beta with the job's read rule replaced. */
  const job = (rule: unknown) =>
    change('beta', (s) => {
      bodyOf(s, 'beta_portal').rules[idOf(s, 'beta_job')].read = rule;
    });
  const rulesOf = (s: Sample) => bodyOf(s, 'beta_portal').rules;
  const open = (s: Sample) => codesOf(s).filter((c) => c === 'portal_rule_open');

  it('portal: a direct eq with the portal record is tied', () => {
    expect(faultsOf(job(when(eq())))).toEqual([]);
  });
  it('portal: an and with the comparison among its parts is tied', () => {
    expect(faultsOf(job(when({ op: 'and', args: [textIsEmpty(), eq()] })))).toEqual([]);
  });
  it('portal: an or around it is open', () => {
    expect(open(job(when({ op: 'or', args: [eq(), textIsEmpty()] })))).not.toEqual([]);
  });
  it('portal: a not is open', () => {
    expect(open(job(when({ op: 'not', arg: eq() })))).not.toEqual([]);
  });
  it('portal: ne is open', () => {
    expect(open(job(when({ op: 'ne', left: jobRef(), right: record })))).not.toEqual([]);
  });
  it('portal: the operand on the other side of eq is tied', () => {
    expect(faultsOf(job(when({ op: 'eq', left: record, right: jobRef() })))).toEqual([]);
  });
  it('portal: via a type that is tied is tied', () => {
    const sample = sampleModule('beta');
    expect(rulesOf(sample)[idOf(sample, 'beta_note')].read.via).toHaveLength(1);
    expect(faultsOf(sample)).toEqual([]);
  });
  it('portal: via a type that is open is open', () => {
    const sample = change('beta', (s) => {
      rulesOf(s)[idOf(s, 'beta_job')].read = { allow: false };
    });
    expect(faultsOf(sample)).toContainEqual({
      path: `objects.${idOf(sample, 'beta_portal')}.body.rules.${idOf(sample, 'beta_note')}.read`,
      code: 'portal_rule_open',
    });
  });
  it('portal: an entry of via with an action asks for the rule of that action', () => {
    const linked = (update: unknown) =>
      change('beta', (s) => {
        const [entry] = rulesOf(s)[idOf(s, 'beta_note')].read.via;
        entry.action = 'update';
        if (update) rulesOf(s)[idOf(s, 'beta_job')].update = update;
      });
    expect(faultsOf(linked(when(eq())))).toEqual([]);
    // The job's read rule is tied, but the link asks for its update rule, which is not there.
    expect(open(linked(undefined))).toHaveLength(1);
  });
  it('portal: a condition beside via is open, also a tied one', () => {
    const sample = change('beta', (s) => {
      const rule = rulesOf(s)[idOf(s, 'beta_note')].read;
      const ref = { field: idOf(s, 'beta_note_job') };
      rule.when = { v: 1, root: { op: 'eq', left: ref, right: record } };
    });
    expect(open(sample)).toHaveLength(1);
  });
  it('portal: a circle of via ties nothing', () => {
    const sample = change('beta', (s) => {
      s.objects.push({
        id: NEW_ID,
        kind: 'field',
        key: 'beta_back',
        rev: 1,
        body: {
          typeId: idOf(s, 'beta_job'),
          type: 'reference',
          name: { en: 'Back' },
          order: 200,
          targetTypeId: idOf(s, 'beta_note'),
        },
      });
      rulesOf(s)[idOf(s, 'beta_job')].read = { allow: true, via: [{ field: NEW_ID }] };
    });
    expect(open(sample)).toHaveLength(2);
  });
  it('portal: a rule that allows without any condition is open', () => {
    expect(open(job({ allow: true }))).not.toEqual([]);
  });
  it('portal: a rule for a type of another module is foreign', () => {
    const sample = change('beta', (s) => {
      rulesOf(s)[NEW_ID] = { read: { allow: true } };
    });
    expect(codesOf(sample)).toContain('foreign_type');
  });
  it('portal: a false rule passes', () => {
    expect(faultsOf(job({ allow: true, when: { v: 1, root: eq() } }))).toEqual([]);
    const sample = change('beta', (s) => {
      rulesOf(s)[idOf(s, 'beta_job')].delete = { allow: false };
      rulesOf(s)[idOf(s, 'beta_job')].update = {
        allow: false,
        when: { v: 1, root: textIsEmpty() },
      };
    });
    expect(faultsOf(sample)).toEqual([]);
  });
});

describe('the rule of an admins role on an effective role', () => {
  const own = 'type-own';
  const other = 'type-other';
  const scope = (tagged: Record<string, string[]> = {}) => ({
    ownTypeIds: [own],
    taggedTypes: new Map(Object.entries(tagged)),
  });
  const role = (more: Json = {}) => ({
    name: { en: 'Admin' },
    grants: {},
    rules: { [own]: { read: { allow: true }, tags: { secret: 'hidden' } } },
    ...more,
  });

  it('admins rule: a sound effective role has no fault', () => {
    expect(adminsRoleFaults(role(), scope({ secret: [own] }))).toEqual([]);
    expect(
      adminsRoleFaults(role({ grants: { customize: false } }), scope({ secret: [own] })),
    ).toEqual([]);
  });
  it('admins rule: a role with grants is refused', () => {
    expect(
      adminsRoleFaults(role({ grants: { manageMembers: true } }), scope({ secret: [own] })),
    ).toEqual([{ path: 'grants', code: 'role_grant' }]);
  });
  it('admins rule: a rule on another type is refused', () => {
    const changed = role({ rules: { [own]: {}, [other]: { read: { allow: true } } } });
    expect(adminsRoleFaults(changed, scope())).toEqual([
      { path: `rules.${other}`, code: 'foreign_type' },
    ]);
  });
  it('admins rule: a tag that also stands on a field of another type is refused', () => {
    expect(adminsRoleFaults(role(), scope({ secret: [own, other] }))).toEqual([
      { path: `rules.${own}.tags.secret`, code: 'foreign_type' },
    ]);
  });
});

describe('admins roles of a module', () => {
  const admin = (s: Sample) => bodyOf(s, 'alpha_admin');
  const at = (s: Sample) => `objects.${idOf(s, 'alpha_admin')}.body`;

  it('admins: rules for the own type are sound', () => {
    const sample = sampleModule('alpha');
    expect(Object.keys(admin(sample).rules)).toEqual(Object.keys(sample.file.types as Json));
    expect(faultsOf(sample)).toEqual([]);
  });
  it('admins: a rule for a type of another module is refused', () => {
    const beta = idOf(sampleModule('beta'), 'beta_job');
    const sample = change('alpha', (s) => {
      admin(s).rules[beta] = { read: { allow: true } };
    });
    expect(faultsOf(sample)).toEqual([
      { path: `${at(sample)}.rules.${beta}`, code: 'foreign_type' },
    ]);
  });
  it('admins: a tag on an own field is sound', () => {
    const sample = change('alpha', (s) => {
      admin(s).tagRules = { alpha_private: 'hidden' };
    });
    expect(faultsOf(sample)).toEqual([]);
  });
  it('admins: a tag of no own field is refused', () => {
    const sample = change('alpha', (s) => {
      bodyOf(s, 'alpha_note').tags = ['alpha_other'];
    });
    expect(codesOf(sample)).toEqual(['foreign_type']);
  });
  it('admins: a tag rule on a foreign type is refused', () => {
    const sample = change('alpha', (s) => {
      admin(s).rules[NEW_ID] = { tags: { alpha_private: 'hidden' } };
    });
    expect(codesOf(sample)).toEqual(['foreign_type']);
  });
});

describe('words', () => {
  const one = (sample: Sample, path: string, code: ModuleFaultCode) =>
    expect(faultsOf(sample)).toEqual([{ path, code }]);

  it("word: a workflow's step text is out of place", () => {
    const sample = change('alpha', (s) => {
      bodyOf(s, 'alpha_added').start = NEW_ID;
      bodyOf(s, 'alpha_added').steps = [
        {
          id: NEW_ID,
          type: 'email',
          to: [{ formula: '"a@b.se"' }],
          subject: { en: word },
          body: { en: 'x' },
        },
      ];
    });
    expect(codesOf(sample)).toContain('word_out_of_place');
    expect(faultsOf(sample).map((f) => f.path)).toContain(
      `objects.${idOf(sample, 'alpha_added')}.body.steps.0.subject.en`,
    );
  });
  it('word: a number pattern is out of place', () => {
    const sample = change('alpha', (s) => {
      bodyOf(s, 'alpha_title').autoNumber = { pattern: word };
    });
    expect(codesOf(sample)).toContain('word_out_of_place');
  });
  it("word: a page's setting, a plain text or a language map, is in place", () => {
    const sample = change('alpha', (s) => {
      bodyOf(s, 'alpha_units').root.settings = { a: word, b: { en: word }, c: [[{ d: word }]] };
    });
    expect(faultsOf(sample)).toEqual([]);
    const keyed = change('alpha', (s) => {
      bodyOf(s, 'alpha_units').root.settings = { [word]: 1 };
    });
    expect(codesOf(keyed)).toContain('word_out_of_place');
  });
  it('word: a nav label is in place, and a page parameter name is not', () => {
    expect(
      faultsOf(
        change('alpha', (s) => {
          bodyOf(s, 'alpha_nav').label = { en: word, sv: word };
        }),
      ),
    ).toEqual([]);
    const sample = change('alpha', (s) => {
      bodyOf(s, 'alpha_nav').icon = word;
    });
    expect(codesOf(sample)).toContain('word_out_of_place');
  });
  it('word: a form there is not is unknown', () => {
    const sample = change('alpha', (s) => {
      bodyOf(s, 'alpha_nav').label = { en: '$t(words:unit.plural)' };
    });
    one(sample, `objects.${idOf(sample, 'alpha_nav')}.body.label.en`, 'unknown_word');
  });
  it('word: 201 characters with each word counted as 40 are too long', () => {
    const label = (plain: number) =>
      change('alpha', (s) => {
        bodyOf(s, 'alpha_nav').label = { en: `${'a'.repeat(plain)}${word}` };
      });
    expect(faultsOf(label(160))).toEqual([]);
    const sample = label(161);
    one(sample, `objects.${idOf(sample, 'alpha_nav')}.body.label.en`, 'too_long');
  });
  it('word: a base manifest is judged too and the name of a module is not composed', () => {
    const doc = {
      schemaVersion: 2,
      objects: [{ id: BASE.role, kind: 'role', key: 'a', rev: 1, body: { name: { en: word } } }],
    };
    expect(parseBaseManifest({}, doc)).toEqual({ manifest: { when: {}, words: true } });
    const sample = change('alpha', (s) => {
      fileOf(s).name = { en: word };
    });
    one(sample, 'file.name.en', 'word_out_of_place');
  });
});

describe('a base manifest', () => {
  it('refuses a key that names nothing and a shape that is wrong', () => {
    const codes = (file: unknown, doc: unknown = baseDoc) => {
      const result = parseBaseManifest(file, doc);
      return 'faults' in result ? result.faults.map((f) => f.code) : [];
    };
    expect(codes({ when: { [`${BASE.role}:${NEW_ID}`]: ['beta'] } })).toEqual(['missing_ref']);
    expect(codes({ when: { [NEW_ID]: ['beta'] } })).toEqual(['missing_ref']);
    expect(codes({ when: { [BASE.workflow]: [] } })).toEqual(['invalid_shape']);
    expect(codes(null)).toEqual(['invalid_shape']);
    expect(codes({}, null)).toEqual(['invalid_shape']);
  });
});

describe('any input', () => {
  /** Every place of a value: the path of member names that reaches it. */
  const places = (value: unknown, at: (string | number)[] = []): (string | number)[][] => {
    if (typeof value !== 'object' || value === null) return [at];
    const list = Object.entries(value).flatMap(([k, v]) => places(v, [...at, k]));
    return [at, ...list];
  };

  it('never throws: 300 changed samples with any JSON in any place', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom<SampleName>('alpha', 'beta'),
        fc.nat(),
        fc.oneof(fc.jsonValue(), fc.constantFrom(word, '__proto__', null)),
        (name, pick, put) => {
          const sample = sampleModule(name) as unknown as Json;
          const all = places(sample).filter((p) => p.length > 0);
          const path = all[pick % all.length] as (string | number)[];
          let target: Json = sample;
          for (const step of path.slice(0, -1)) target = target[step];
          target[path[path.length - 1] as string] = put;
          const result = parseModule(sample as unknown as Sample, sampleRefs);
          if ('faults' in result) {
            for (const f of result.faults) expect(MODULE_FAULT_CODES).toContain(f.code);
          }
          parseBaseManifest(sample.file, { objects: sample.objects });
          adminsRoleFaults(put, { ownTypeIds: [], taggedTypes: new Map() });
        },
      ),
      { numRuns: 300 },
    );
  });
});
