// Fixtures of the module settings tests (TSETS04): a module of every kind of value with a run-
// unique name (preset rows are platform data and outlive a run), a fresh tenant, and reads of
// the tables the app's roles may not read (audit, outbox) as the migrator.
import type { Actor } from '@erp/db';
import { newId } from '@erp/db/id';
import { defineModule, defineSetting, f, type ModuleSettings } from '@erp/settings-registry';
import { RUN } from './rows.ts';

export * from './rows.ts';

let seq = 0;
/** A module name unique to this run and call (`[a-z][a-z0-9_]{0,39}`). */
export const moduleName = (label: string): string => `${label}_${RUN}_${++seq}`;

export const actorOf = (userId: string | null = newId()): Actor => ({
  userId,
  staffId: null,
  requestId: `tsets04-${newId()}`,
});

const label = (key: string) => `tset:settings.${key.replaceAll('.', '_')}`;

/** A module with one setting of each kind, the layer options and a sensitive value. */
export function fixtureModule(name: string): ModuleSettings {
  return defineModule(name, [
    defineSetting({
      module: name,
      key: 'reply.greeting',
      field: f.text({ minLength: 1, maxLength: 120 }),
      default: 'Hello',
      tenantEditable: true,
      labelKey: label('greeting'),
    }),
    defineSetting({
      module: name,
      key: 'reply.tone',
      field: f.choice([
        { value: 'friendly', labelKey: 'tset:tone.friendly' },
        { value: 'formal', labelKey: 'tset:tone.formal' },
        { value: 'direct', labelKey: 'tset:tone.direct' },
      ]),
      default: 'friendly',
      tenantEditable: true,
      labelKey: label('tone'),
    }),
    defineSetting({
      module: name,
      key: 'reply.channels',
      field: f.choice(
        [
          { value: 'email', labelKey: 'tset:channel.email' },
          { value: 'sms', labelKey: 'tset:channel.sms' },
          { value: 'chat', labelKey: 'tset:channel.chat' },
        ],
        { multiple: true },
      ),
      default: ['email'],
      tenantEditable: true,
      labelKey: label('channels'),
    }),
    defineSetting({
      module: name,
      key: 'reply.limit',
      field: f.number({ min: 0, max: 100, integer: true }),
      default: 10,
      tenantEditable: true,
      labelKey: label('limit'),
    }),
    defineSetting({
      module: name,
      key: 'reply.ratio',
      field: f.number({ min: 0, max: 1 }),
      default: 0.5,
      tenantEditable: true,
      labelKey: label('ratio'),
    }),
    defineSetting({
      module: name,
      key: 'reply.enabled',
      field: f.boolean(),
      default: true,
      tenantEditable: true,
      labelKey: label('enabled'),
    }),
    defineSetting({
      module: name,
      key: 'reply.release',
      field: f.nullable(f.number({ min: 1, max: 600, integer: true }), 'tset:settings.never'),
      default: 30,
      tenantEditable: true,
      labelKey: label('release'),
    }),
    defineSetting({
      module: name,
      key: 'reply.banned',
      field: f.list(f.text({ maxLength: 40 })),
      default: [],
      tenantEditable: true,
      labelKey: label('banned'),
    }),
    defineSetting({
      module: name,
      key: 'reply.window',
      field: f.object({
        open: { labelKey: 'tset:window.open', field: f.time() },
        close: { labelKey: 'tset:window.close', field: f.time() },
      }),
      default: { open: '09:00', close: '17:00' },
      tenantEditable: true,
      labelKey: label('window'),
    }),
    defineSetting({
      module: name,
      key: 'pricing.max_discount',
      field: f.money({ currencies: ['EUR', 'USD'], min: 0, max: 1_000_000 }),
      default: { amount: 5000, currency: 'EUR' },
      tenantEditable: true,
      labelKey: label('maxDiscount'),
    }),
    defineSetting({
      module: name,
      key: 'text.zip',
      field: f.text(),
      default: 'none',
      tenantEditable: true,
      labelKey: label('zip'),
    }),
    defineSetting({
      module: name,
      key: 'text.note',
      field: f.text({ multiline: true }),
      default: 'none',
      tenantEditable: true,
      labelKey: label('note'),
    }),
    defineSetting({
      module: name,
      key: 'alerts.recipient',
      field: f.text({ format: 'email' }),
      default: 'nobody@example.test',
      tenantEditable: true,
      sensitive: true,
      labelKey: label('recipient'),
    }),
    defineSetting({
      module: name,
      key: 'plan.quota',
      field: f.number({ min: 0, max: 1000, integer: true }),
      default: 100,
      scopes: ['preset'],
      labelKey: label('quota'),
    }),
    defineSetting({
      module: name,
      key: 'plan.style',
      field: f.choice([
        { value: 'plain', labelKey: 'tset:style.plain' },
        { value: 'rich', labelKey: 'tset:style.rich' },
      ]),
      default: 'plain',
      labelKey: label('style'),
    }),
  ]);
}

/** The error a promise rejects with (fails the test when it resolves). */
export async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}
