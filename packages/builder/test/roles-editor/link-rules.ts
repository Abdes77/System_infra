// Whole action rules whose links name an `action` (permissions.md §1.3), beside `KEPT_RULES` of
// ../condition/cases.ts (KU2a). `update` lets a link count only when the holder of the role may
// change the linked record: written back without its action, such a rule would be wider.
import { COMPANY, CONTACTS, LINK_FIELDS, OPEN, STATUS } from '../condition/cases.ts';

type Link = { field: string; action?: 'read' | 'update' };
const link = (field: string, action?: Link['action']): Link =>
  action ? { field, action } : { field };
const isOpen = {
  v: 1,
  root: { op: 'eq', left: { field: STATUS }, right: { value: OPEN } },
};

export const KEPT_LINK_RULES: {
  name: string;
  rule: { allow: boolean; [member: string]: unknown };
}[] = [
  {
    name: 'links that ask to change the linked record',
    rule: { allow: true, via: [link(COMPANY, 'update'), link(CONTACTS, 'update')] },
  },
  { name: 'one link that asks to change', rule: { allow: true, via: [link(COMPANY, 'update')] } },
  {
    name: 'links that say they ask to read',
    rule: { allow: true, via: [link(COMPANY, 'read'), link(CONTACTS, 'read')] },
  },
  {
    name: 'a link with an action after one without',
    rule: { allow: true, via: [link(COMPANY), link(CONTACTS, 'update')] },
  },
  {
    name: 'a link with an action before one without',
    rule: { allow: true, via: [link(CONTACTS, 'read'), link(COMPANY)] },
  },
  {
    name: 'the same field once with each action',
    rule: { allow: true, via: [link(COMPANY, 'update'), link(COMPANY, 'read')] },
  },
  {
    name: 'links with an action and a condition',
    rule: { allow: true, when: isOpen, via: [link(COMPANY, 'update'), link(CONTACTS)] },
  },
  {
    name: 'not allowed, with links that have an action',
    rule: { allow: false, via: [link(COMPANY, 'update')] },
  },
  {
    name: '20 links, the last one with an action',
    rule: {
      allow: true,
      via: LINK_FIELDS.map((f, i) =>
        link(f.id, i === LINK_FIELDS.length - 1 ? 'update' : undefined),
      ),
    },
  },
];
