// The CRM template's inbox types arrive by an upgrade (step TINBS02, QINB.2, QINB.90): a tenant on
// the CRM version before `inbox_conversation`, `inbox_message` and `lead`, with a field of its own
// on `deal`, is planned onto the full template. The plan has no issue, adds the three types with
// their fields, changes only the roles besides, and keeps the tenant's own field.
import { join } from 'node:path';
import {
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  effectiveConfig,
  parseConfigDoc,
  planUpgrade,
  stackIssues,
  toSchemaView,
  type UpgradeCurrent,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const full = parseConfigDoc(crm.doc);
const typeOf = (key: string): ConfigObject => {
  const found = full.objects.find((o) => o.kind === 'record_type' && o.key === key);
  if (!found) throw new Error(`crm has no record type ${key}`);
  return found;
};
const INBOX_KEYS = ['inbox_conversation', 'inbox_message', 'lead'];
const INBOX_IDS = new Set(INBOX_KEYS.map((key) => typeOf(key).id));
const DEAL = typeOf('deal').id;
const OWN_FIELD = '0190f300-0000-7000-8000-000000036901';
const typeIdOf = (o: ConfigObject): string | undefined => (o.body as { typeId?: string }).typeId;

/** The CRM document as it was before this step: without the three types, their fields and rules. */
function withoutInbox(doc: ConfigDoc): ConfigDoc {
  const objects = doc.objects
    .filter((o) => !INBOX_IDS.has(o.id) && !INBOX_IDS.has(typeIdOf(o) ?? ''))
    .map((o) => {
      if (o.kind !== 'role') return o;
      const body = o.body as { rules: Record<string, unknown> };
      const rules = Object.fromEntries(
        Object.entries(body.rules).filter(([typeId]) => !INBOX_IDS.has(typeId)),
      );
      return { ...o, body: { ...body, rules } } as ConfigObject;
    });
  return { ...doc, objects };
}

const before = withoutInbox(full);
// configuration.md §6.6: an object a new template version changes has a greater `rev`.
const changed = new Set(
  before.objects
    .filter((o) => {
      const now = full.objects.find((x) => x.id === o.id);
      return JSON.stringify(now?.body) !== JSON.stringify(o.body);
    })
    .map((o) => o.id),
);
const target: ConfigLayer = {
  templateId: crm.id,
  version: 2,
  doc: {
    ...full,
    objects: full.objects.map((o) => (changed.has(o.id) ? { ...o, rev: o.rev + 1 } : o)),
  },
};
const ownField = {
  id: OWN_FIELD,
  kind: 'field',
  key: 'x_source',
  rev: 1,
  body: { typeId: DEAL, type: 'text', name: { en: 'Source' }, order: 900 },
} as ConfigObject;
const current: UpgradeCurrent = {
  layers: [{ templateId: crm.id, version: 1, doc: before }],
  doc: { schemaVersion: full.schemaVersion, objects: [ownField] },
};

describe('the CRM upgrade that brings the inbox types', () => {
  it('the version before is sound on its own, with the own field on deal', () => {
    expect(before.objects.length).toBeLessThan(full.objects.length);
    expect(stackIssues(current)).toEqual([]);
  });

  it('plans the upgrade without an issue and adds the three types with their fields', () => {
    const plan = planUpgrade(current, target);
    expect(plan.issues).toEqual([]);
    expect(plan.from).toEqual({ templateId: crm.id, version: 1 });
    expect(plan.to).toEqual({ templateId: crm.id, version: 2 });
    const added = plan.items.filter((i) => i.change === 'added');
    expect(
      added
        .filter((i) => i.kind === 'record_type')
        .map((i) => i.key)
        .sort(),
    ).toEqual(INBOX_KEYS);
    const inboxObjects = full.objects.filter(
      (o) => INBOX_IDS.has(o.id) || INBOX_IDS.has(typeIdOf(o) ?? ''),
    );
    expect(added.map((i) => i.id).sort()).toEqual(inboxObjects.map((o) => o.id).sort());
    // Besides the additions only the three roles change: they gain the rules of the new types.
    const others = plan.items.filter((i) => i.change !== 'added');
    expect(others.map((i) => [i.kind, i.change])).toEqual([
      ['role', 'changed'],
      ['role', 'changed'],
      ['role', 'changed'],
    ]);
    expect(plan.doc.objects).toEqual([ownField]);
  });

  it('the upgraded stack is sound and holds the types, the own field and the rules', () => {
    const plan = planUpgrade(current, target);
    const stack = { layers: [target], doc: plan.doc };
    expect(stackIssues(stack)).toEqual([]);
    const schema = toSchemaView(effectiveConfig(stack));
    for (const key of INBOX_KEYS) expect(schema.types.map((t) => t.key)).toContain(key);
    const deal = schema.types.find((t) => t.id === DEAL);
    expect(deal?.fields.map((f) => f.id)).toContain(OWN_FIELD);
    const lead = typeOf('lead').id;
    const conversation = schema.types.find((t) => t.key === 'inbox_conversation');
    expect(conversation?.fields.find((f) => f.key === 'lead')).toMatchObject({
      type: 'reference',
      targetTypeId: lead,
      required: true,
      onDelete: 'block',
    });
    for (const role of target.doc.objects.filter((o) => o.kind === 'role')) {
      if (role.key === 'finance') continue; // Came later (T15IS14), without a rule on these types.
      const rules = (role.body as { rules: Record<string, unknown> }).rules;
      for (const id of INBOX_IDS) expect(Object.keys(rules)).toContain(id);
    }
  });
});

describe('the inbox types of the CRM template', () => {
  const P = '0190f200-0000-7000-8000-';
  const fieldsOf = (typeId: string) =>
    full.objects
      .filter((o) => o.kind === 'field' && typeIdOf(o) === typeId)
      .map((o) => [o.id.slice(P.length), o.key, (o.body as { type: string }).type]);

  it('have the fixed ids, keys and field types of design 4.2 and 13 L1', () => {
    expect(['inbox_conversation', 'inbox_message', 'lead'].map((k) => typeOf(k).id)).toEqual([
      `${P}000000036001`,
      `${P}000000036002`,
      `${P}000000036003`,
    ]);
    expect(fieldsOf(`${P}000000036001`)).toEqual([
      ['000000036101', 'subject', 'text'],
      ['000000036102', 'channel', 'choice'],
      ['000000036103', 'customer_name', 'text'],
      ['000000036104', 'customer_email', 'email'],
      ['000000036105', 'customer_phone', 'phone'],
      ['000000036106', 'status', 'choice'],
      ['000000036107', 'assignee', 'user'],
      ['000000036108', 'last_message_at', 'dateTime'],
      ['000000036109', 'last_message_preview', 'text'],
      ['000000036110', 'ai_state', 'choice'],
      ['000000036111', 'lead', 'reference'],
    ]);
    expect(fieldsOf(`${P}000000036002`)).toEqual([
      ['000000036201', 'conversation', 'reference'],
      ['000000036202', 'direction', 'choice'],
      ['000000036203', 'author', 'choice'],
      ['000000036204', 'author_user', 'user'],
      ['000000036205', 'body', 'longText'],
      ['000000036206', 'preview', 'text'],
      ['000000036207', 'sent_at', 'dateTime'],
      ['000000036208', 'kind', 'choice'],
      ['000000036209', 'email_subject', 'text'],
      // The customer's pictures and files (TINB2S08b), an optional key of the inbox's binding.
      ['000000036215', 'attachments', 'attachment'],
      // The WhatsApp template fields (TINB2S07), optional keys of the inbox's binding.
      ['000000036216', 'template_name', 'text'],
      ['000000036217', 'template_language', 'text'],
      ['000000036218', 'template_params', 'longText'],
    ]);
    expect(fieldsOf(`${P}000000036003`)).toEqual([
      ['000000036301', 'name', 'text'],
      ['000000036302', 'email', 'email'],
      ['000000036303', 'phone', 'phone'],
      ['000000036304', 'channels', 'multiChoice'],
      ['000000036305', 'last_message_at', 'dateTime'],
      ['000000036306', 'last_message_preview', 'text'],
      ['000000036307', 'last_channel', 'choice'],
      ['000000036308', 'assignee', 'user'],
      // TINB4S01: the qualification fields (crm-leads-upgrade.test.ts proves their upgrade).
      ['000000036309', 'address', 'text'],
      ['000000036310', 'service', 'text'],
      ['000000036311', 'urgency', 'choice'],
      ['000000036312', 'budget', 'money'],
      ['000000036313', 'score', 'number'],
      ['000000036314', 'qualified', 'boolean'],
      ['000000036315', 'status', 'choice'],
      ['000000036316', 'reasons', 'longText'],
      ['000000036317', 'missing', 'longText'],
      ['000000036318', 'assessed_at', 'dateTime'],
      ['000000036319', 'merged_into', 'reference'],
    ]);
    const byId = (id: string) => full.objects.find((o) => o.id === `${P}${id}`)?.body;
    expect(byId('000000036201')).toMatchObject({
      targetTypeId: `${P}000000036001`,
      required: true,
      indexed: true,
      onDelete: 'cascade',
    });
    const channels = ['email', 'whatsapp', 'messenger', 'instagram', 'widget', 'test'];
    for (const id of ['000000036102', '000000036304', '000000036307']) {
      const options = (byId(id) as { options: { id: string }[] }).options;
      expect(options.map((o) => o.id)).toEqual(channels);
    }
    // TINB3S01: the AI state of a conversation, a choice that is not required.
    const aiState = byId('000000036110') as {
      required?: boolean;
      options: { id: string; label: Record<string, string> }[];
    };
    expect(aiState.options.map((o) => o.id)).toEqual(['off', 'on', 'paused']);
    for (const o of aiState.options) expect(typeof o.label.en).toBe('string');
    expect(aiState.required ?? false).toBe(false);
    expect((byId('000000036001') as { labelFieldId: string }).labelFieldId).toBe(
      `${P}000000036101`,
    );
    expect((byId('000000036002') as { labelFieldId: string }).labelFieldId).toBe(
      `${P}000000036206`,
    );
    expect((byId('000000036003') as { labelFieldId: string }).labelFieldId).toBe(
      `${P}000000036301`,
    );
  });

  it('give each role on conversations and messages its note rights, on leads its deal actions', () => {
    const NOTE = typeOf('note').id;
    const actions = (rule: Record<string, unknown>) =>
      Object.fromEntries(
        ['read', 'create', 'update', 'delete'].filter((a) => a in rule).map((a) => [a, rule[a]]),
      );
    // `finance` (T15IS14) came later and has no rule on the inbox types.
    const later = full.objects.filter((o) => o.kind === 'role' && o.key === 'finance');
    const named = later.map((o) => Object.keys((o.body as { rules: object }).rules));
    expect(named.map((ids) => ids.filter((id) => INBOX_IDS.has(id)))).toEqual([[]]);
    const roles = full.objects.filter((o) => o.kind === 'role' && !later.includes(o));
    expect(roles.length).toBe(3);
    for (const role of roles) {
      const rules = (role.body as { rules: Record<string, Record<string, unknown>> }).rules;
      const [conversation, message, lead] = INBOX_KEYS.map((k) => rules[typeOf(k).id]);
      expect(conversation, role.key).toEqual(rules[NOTE]);
      expect(message, role.key).toEqual(rules[NOTE]);
      expect(lead, role.key).toEqual(actions(rules[DEAL] ?? {}));
      expect(lead, role.key).not.toHaveProperty('fields');
    }
  });
});
