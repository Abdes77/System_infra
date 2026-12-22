// The fields an import may add to the CRM template: exactly these keys and types, for every
// known system. A field is made only where an export has its column.
import type { TargetField } from '../../packages/intake/src/index.ts';

export const NEW_FIELDS: Record<string, Record<string, TargetField['type']>> = {
  contact: {
    mobile_phone: 'phone',
    business_phone: 'phone',
    home_phone: 'phone',
    phone_2: 'phone',
    phone_3: 'phone',
    email_2: 'email',
    email_3: 'email',
    address: 'longText',
    billing_address: 'longText',
    notes: 'longText',
    company_name: 'text',
    labels: 'text',
    website: 'url',
    lifecycle_stage: 'choice',
    lead_source: 'choice',
    last_activity: 'date',
    email_opt_out: 'boolean',
    do_not_call: 'boolean',
    is_company: 'boolean',
    private: 'boolean',
  },
  lead: {
    company_name: 'text',
    status: 'choice',
    source: 'choice',
    description: 'longText',
    mobile_phone: 'phone',
    email_opt_out: 'boolean',
    do_not_call: 'boolean',
    converted: 'boolean',
  },
  company: { employees: 'number' },
  deal: { pipeline: 'choice', lost_reason: 'text' },
  task: { description: 'longText', activity_type: 'choice', company: 'reference' },
};
