// A small module of settings for the tests of this package (TSETS02 reuses it). One setting
// per builder kind, the layer options and a sensitive value.
import { createRegistry, defineModule, defineSetting, f } from '../src/index.ts';

export const replyDelay = defineSetting({
  module: 'demo',
  key: 'reply.delay',
  field: f.duration({ min: 0, max: 3600 }),
  default: 30,
  labelKey: 'demo:settings.reply.delay',
  helpKey: 'demo:settings.reply.delayHelp',
});

export const greeting = defineSetting({
  module: 'demo',
  key: 'reply.greeting',
  field: f.text({ minLength: 1, maxLength: 120 }),
  default: '  Hello  ',
  tenantEditable: true,
  labelKey: 'demo:settings.reply.greeting',
});

export const autoReply = defineSetting({
  module: 'demo',
  key: 'reply.enabled',
  field: f.boolean(),
  default: false,
  scopes: ['tenant'],
  tenantEditable: true,
  labelKey: 'demo:settings.reply.enabled',
});

export const maxDiscount = defineSetting({
  module: 'demo',
  key: 'pricing.max_discount',
  field: f.money({ currencies: ['EUR', 'USD'], min: 0, max: 1_000_000 }),
  default: { amount: 5000, currency: 'EUR' },
  scopes: ['preset'],
  labelKey: 'demo:settings.pricing.maxDiscount',
});

export const discountPercent = defineSetting({
  module: 'demo',
  key: 'pricing.discount_percent',
  field: f.number({ min: 0, max: 100, integer: true, unitKey: 'common:unit.percent' }),
  default: 10,
  labelKey: 'demo:settings.pricing.discountPercent',
});

export const quietFrom = defineSetting({
  module: 'demo',
  key: 'hours.quiet_from',
  field: f.time(),
  default: '21:00',
  labelKey: 'demo:settings.hours.quietFrom',
});

export const channels = defineSetting({
  module: 'demo',
  key: 'reply.channels',
  field: f.choice(
    [
      { value: 'email', labelKey: 'demo:channel.email' },
      { value: 'sms', labelKey: 'demo:channel.sms' },
      { value: 'chat', labelKey: 'demo:channel.chat' },
    ],
    { multiple: true, minItems: 1 },
  ),
  default: ['chat', 'email'],
  tenantEditable: true,
  labelKey: 'demo:settings.reply.channels',
});

export const tone = defineSetting({
  module: 'demo',
  key: 'reply.tone',
  field: f.choice([
    { value: 'friendly', labelKey: 'demo:tone.friendly' },
    { value: 'formal', labelKey: 'demo:tone.formal' },
  ]),
  default: 'friendly',
  labelKey: 'demo:settings.reply.tone',
});

export const contacts = defineSetting({
  module: 'demo',
  key: 'alerts.contacts',
  field: f.list(
    f.object({
      name: { labelKey: 'demo:contact.name', field: f.text({ minLength: 1 }) },
      email: { labelKey: 'demo:contact.email', field: f.text({ format: 'email', minLength: 1 }) },
    }),
    { itemLabelKey: 'demo:contact.one', maxItems: 5, unique: 'email' },
  ),
  default: [],
  sensitive: true,
  labelKey: 'demo:settings.alerts.contacts',
});

export const dailyLimit = defineSetting({
  module: 'demo',
  key: 'limits.daily',
  field: f.nullable(f.number({ min: 1, max: 1000, integer: true }), 'common:noLimit'),
  default: null,
  labelKey: 'demo:settings.limits.daily',
});

export const demoSettings = [
  replyDelay,
  greeting,
  autoReply,
  maxDiscount,
  discountPercent,
  quietFrom,
  channels,
  tone,
  contacts,
  dailyLimit,
] as const;

export const demoModule = defineModule('demo', demoSettings);

export const otherSetting = defineSetting({
  module: 'alpha',
  key: 'enabled',
  field: f.boolean(),
  default: true,
  labelKey: 'alpha:settings.enabled',
});

export const alphaModule = defineModule('alpha', [otherSetting]);

/** Registered out of order on purpose: the registry sorts by module name. */
export const registry = createRegistry([demoModule, alphaModule]);

/** English text of the setting label keys above, for the docs renderer (TSETS02). */
export const englishLabels: Readonly<Record<string, string>> = {
  'demo:settings.reply.delay': 'Reply delay',
  'demo:settings.reply.greeting': 'Greeting',
  'demo:settings.reply.enabled': 'Automatic replies',
  'demo:settings.pricing.maxDiscount': 'Largest discount',
  'demo:settings.pricing.discountPercent': 'Discount percent',
  'demo:settings.hours.quietFrom': 'Quiet hours start',
  'demo:settings.reply.channels': 'Reply channels',
  'demo:settings.reply.tone': 'Tone',
  'demo:settings.alerts.contacts': 'Alert contacts',
  'demo:settings.limits.daily': 'Daily limit',
  'alpha:settings.enabled': 'Enabled',
};

export const label = (catalogKey: string): string | undefined =>
  Object.hasOwn(englishLabels, catalogKey) ? englishLabels[catalogKey] : undefined;
