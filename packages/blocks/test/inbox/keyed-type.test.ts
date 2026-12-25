// `keyedType`: field ids by key from the record types of the page; what the member may not see is
// absent, never an error. The required keys are checked against the types of `templates/crm`.
import { readdirSync, readFileSync } from 'node:fs';
import type { ResolvedRecordType } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { keyedType, REQUIRED_FIELD_KEYS } from '../../src';

const type = (key: string, fields: string[]): ResolvedRecordType =>
  ({
    id: `type-${key}`,
    key,
    fields: fields.map((f) => ({ id: `field-${f}`, key: f })),
  }) as ResolvedRecordType;

const lead = type('lead', ['name', 'email', 'assignee', 'last_message_at']);

describe('keyedType', () => {
  it('gives the type, its id and the ids of the fields asked for', () => {
    const found = keyedType([type('task', []), lead], 'lead', REQUIRED_FIELD_KEYS.lead, [
      'assignee',
    ]);
    expect(found?.type).toBe(lead);
    expect(found?.typeId).toBe('type-lead');
    expect(found?.field('name')).toBe('field-name');
    expect(found?.field('last_message_at')).toBe('field-last_message_at');
    expect(found?.field('assignee')).toBe('field-assignee');
    expect(found?.missing).toEqual([]);
  });

  it('gives null when the type is not there', () => {
    expect(keyedType([lead], 'inbox_message', REQUIRED_FIELD_KEYS.inbox_message, [])).toBeNull();
    expect(keyedType([], 'lead', [], [])).toBeNull();
  });

  it('leaves a hidden optional field out without calling it missing', () => {
    const hidden = type('lead', ['name', 'last_message_at']);
    const found = keyedType([hidden], 'lead', REQUIRED_FIELD_KEYS.lead, ['assignee', 'channels']);
    expect(found?.field('assignee')).toBeUndefined();
    expect(found?.field('channels')).toBeUndefined();
    expect(found?.missing).toEqual([]);
  });

  it('names the required keys the type has no field for', () => {
    const message = type('inbox_message', ['direction', 'body']);
    const found = keyedType([message], 'inbox_message', REQUIRED_FIELD_KEYS.inbox_message, []);
    expect(found?.missing).toEqual(['conversation', 'sent_at']);
    expect(found?.field('conversation')).toBeUndefined();
    expect(found?.field('body')).toBe('field-body');
  });

  it('does not take a field by its id, or resolve a key that was not asked for', () => {
    const found = keyedType([lead], 'lead', ['name'], []);
    expect(found?.field('field-name')).toBeUndefined();
    expect(found?.field('email')).toBeUndefined();
    expect(found?.field('toString')).toBeUndefined();
  });

  it('has every required key in the types of the CRM template', () => {
    type Obj = { id: string; kind: string; key: string; body: { typeId?: string } };
    const objects = readdirSync('templates/crm/objects')
      .filter((f) => f.endsWith('.json'))
      .flatMap(
        (f) =>
          (JSON.parse(readFileSync(`templates/crm/objects/${f}`, 'utf8')) as { objects?: Obj[] })
            .objects ?? [],
      );
    const types = objects
      .filter((o) => o.kind === 'record_type')
      .map(
        (t) =>
          ({
            id: t.id,
            key: t.key,
            fields: objects.filter((f) => f.kind === 'field' && f.body.typeId === t.id),
          }) as unknown as ResolvedRecordType,
      );
    for (const [key, required] of Object.entries(REQUIRED_FIELD_KEYS)) {
      expect(keyedType(types, key, required, [])?.missing, key).toEqual([]);
    }
  });
});
