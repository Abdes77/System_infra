// A configuration for member-policy.test.ts and server/member-policy.test.ts: a deal whose amount,
// and a type of its own, only a role shows that has a condition on the member's colleagues; a view
// and a page that name the amount.
import { ORG_ATTRIBUTES_CAP, type PolicyUser } from '@erp/permissions';
import type { ConfigInput, ConfigObject } from '../src/index.ts';

export const id = (n: number): string => `0190f421-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const DEAL = id(1);
export const TEAM_ONLY = id(2);
export const NAME = id(10);
export const AMOUNT = id(11);
export const TEAM_FIELD = id(12);
const PLAIN_ROLE = id(20);
const TEAM_ROLE = id(21);
export const VIEW_NAME = id(30);
const VIEW_AMOUNT = id(31);
export const PAGE = id(40);
export const HELD = [PLAIN_ROLE, TEAM_ROLE];

const object = (n: string, kind: string, key: string, body: object): ConfigObject =>
  ({ id: n, kind, key, rev: 1, body }) as ConfigObject;
const type = (n: string, key: string) =>
  object(n, 'record_type', key, {
    name: { en: key },
    pluralName: { en: key },
    storage: 'json',
  });
const field = (n: string, typeId: string, key: string, fieldType = 'text') =>
  object(n, 'field', key, { typeId, type: fieldType, name: { en: key }, order: 1 });
const allow = { allow: true };
const ofColleagues = {
  allow: true,
  when: {
    v: 1,
    root: { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] },
  },
};
const rules = (read: object) => ({ read, create: read, update: read, delete: read });
const role = (n: string, key: string, body: object) =>
  object(n, 'role', key, { name: { en: key }, grants: {}, ...body });
const list = (n: number, column: string) => ({
  id: id(n),
  type: 'table',
  v: 1,
  settings: { typeId: DEAL, columns: [{ field: column }] },
});

export const input: ConfigInput = {
  layers: [],
  doc: {
    schemaVersion: 1,
    objects: [
      type(DEAL, 'x_deal'),
      type(TEAM_ONLY, 'x_team_only'),
      field(NAME, DEAL, 'x_name'),
      field(AMOUNT, DEAL, 'x_amount'),
      field(TEAM_FIELD, TEAM_ONLY, 'x_team_field'),
      role(PLAIN_ROLE, 'x_plain', {
        rules: { [DEAL]: { ...rules(allow), fields: { [AMOUNT]: 'hidden' } } },
      }),
      role(TEAM_ROLE, 'x_team', {
        rules: { [DEAL]: rules(ofColleagues), [TEAM_ONLY]: rules(ofColleagues) },
      }),
      ...(
        [
          [VIEW_NAME, 'x_view_name', NAME],
          [VIEW_AMOUNT, 'x_view_amount', AMOUNT],
        ] as const
      ).map(([n, key, column]) =>
        object(n, 'view', key, { name: { en: key }, typeId: DEAL, columns: [column] }),
      ),
      object(PAGE, 'page', 'x_page', {
        title: { en: 'Page' },
        params: [],
        vars: [],
        root: {
          id: id(50),
          type: 'stack',
          v: 1,
          settings: {},
          children: [list(51, NAME), list(52, AMOUNT)],
        },
      }),
    ],
  },
  features: ['views.core'],
};

const people = (n: number) => Array.from({ length: n }, (_, i) => id(1000 + i));
export const member = (colleagues: string[]): PolicyUser => ({ id: id(99), colleagues });
export const FEW = member(people(3));
export const MANY = member(people(ORG_ATTRIBUTES_CAP + 1));
