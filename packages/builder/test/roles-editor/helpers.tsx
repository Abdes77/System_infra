// The roles and versions sections on a memory source (see ../schema-editor/helpers.tsx).
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { DraftOp, RoleBody } from '@erp/config';
import { act } from 'react';
import { vi } from 'vitest';
import { Builder, type BuilderApi, type VersionEntry } from '../../src/index.tsx';
import { type BuilderSection, defaultSections } from '../../src/sections.ts';
import { COMPANY_TYPE, CONTACT_TYPE, FIELDS, LINK_FIELDS, TYPE_ID } from '../condition/cases.ts';
import { click, mount, setValue } from '../forms/helpers.tsx';
import { live, memorySource, type Source, settle } from '../schema-editor/helpers.tsx';

export {
  ADMIN,
  COMPANIES_PAGE,
  COMPANY,
  HOME_PAGE,
  live,
  memorySource,
  NAME_FIELD,
  SALES,
  settle,
} from '../schema-editor/helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

export function withVersions(source: ReturnType<typeof memorySource>, list: VersionEntry[]) {
  const rollback = vi.fn(async () => undefined);
  const versions = vi.fn(async () => structuredClone(list));
  return Object.assign(source, { versions, rollback });
}

export async function openSection(
  section: 'Roles' | 'Versions',
  source = memorySource(),
  features: string[] = ['core', 'builder'],
  sections: readonly BuilderSection[] = defaultSections,
) {
  const view = mount();
  const api = { me: { get: vi.fn(async () => ({ features })) }, builder: {} };
  /** Renders the builder again, as a caller that changed does. */
  const again = () =>
    view.render(
      <Builder
        api={api as unknown as BuilderApi}
        registry={registry}
        source={source}
        sections={sections}
      />,
    );
  await again();
  await settle();
  const tab = [...view.host.querySelectorAll('nav button')].find(
    (b) => b.textContent === section,
  ) as HTMLElement;
  await act(async () => tab.click());
  await settle();
  return { view, host: view.host, source, again };
}

export const select = (host: ParentNode, label: string) =>
  host.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;
export const roleButton = (host: ParentNode, key: string) =>
  host.querySelector(`[data-slot="role-list"] [data-role-key="${key}"]`) as HTMLElement;

// ---------- one role with rules on the record type of the condition cases ----------

export const RULE_ROLE = '0190f302-0000-7000-8000-00000000d0c1';
const ruleRole = { id: RULE_ROLE, key: 'x_rules', name: { en: 'Rules' } };
/** The fields of `FIELDS` a record type has itself: all but the system fields. */
export const OWN_FIELDS = [...FIELDS.filter((f) => typeof f.name !== 'string'), ...LINK_FIELDS];

/** A draft with that record type, the types its links lead to, and a role with `rules` on it. */
export async function ruleSource(typeRule: unknown): Promise<Source> {
  const source = memorySource();
  const type = (id: string, key: string, name: string): DraftOp => ({
    op: 'add',
    object: {
      id,
      kind: 'record_type',
      key,
      body: {
        name: { en: name },
        pluralName: { en: `${name}s` },
        storage: 'json',
        labelFieldId: OWN_FIELDS[0]?.id as string,
      },
    },
  });
  const ops: DraftOp[] = [
    type(TYPE_ID, 'x_deal', 'Deal'),
    type(COMPANY_TYPE, 'x_firm', 'Firm'),
    type(CONTACT_TYPE, 'x_contact', 'Contact'),
    ...OWN_FIELDS.map(
      (f, i): DraftOp => ({
        op: 'add',
        object: {
          id: f.id,
          kind: 'field',
          key: `x_field_${i}`,
          body: {
            typeId: TYPE_ID,
            type: f.type,
            name: f.name as Record<string, string>,
            order: i,
            ...(f.options
              ? { options: f.options.map((o) => ({ id: o.id, label: o.label ?? {} })) }
              : {}),
            ...(f.targetTypeId ? { targetTypeId: f.targetTypeId } : {}),
          },
        } as Extract<DraftOp, { op: 'add' }>['object'],
      }),
    ),
    {
      op: 'add',
      object: {
        id: RULE_ROLE,
        kind: 'role',
        key: ruleRole.key,
        body: { name: ruleRole.name, grants: {}, rules: { [TYPE_ID]: typeRule } } as RoleBody,
      },
    },
  ];
  await source.apply(source.state(), ops);
  source.calls.length = 0;
  return source;
}

/** Gives the role this whole body, or a field these tags, as somebody else would in the draft. */
export async function inDraft(
  source: Source,
  change: {
    role?: Partial<RoleBody>;
    tags?: Record<string, string[]>;
    computed?: [string, string];
  },
) {
  const objects = live(source);
  const bodyOf = (id: string) => objects.find((o) => o.id === id)?.body as object;
  const ops: DraftOp[] = Object.entries(change.tags ?? {}).map(([id, tags]) => ({
    op: 'update',
    id,
    body: { ...bodyOf(id), tags } as never,
  }));
  if (change.role) {
    ops.push({
      op: 'update',
      id: RULE_ROLE,
      body: { ...bodyOf(RULE_ROLE), ...change.role } as never,
    });
  }
  if (change.computed) {
    const [id, formula] = change.computed;
    ops.push({ op: 'update', id, body: { ...bodyOf(id), computed: { formula } } as never });
  }
  if (ops.length > 0) await source.apply(source.state(), ops);
  source.calls.length = 0;
}

/** The role as the draft holds it. */
export const ruleRoleIn = (source: Source): RoleBody =>
  live(source).find((o) => o.id === RULE_ROLE)?.body as RoleBody;

/** The record type of the condition cases in the open role, and the button that opens a part. */
export const dealBox = (host: ParentNode) =>
  host.querySelector('[data-slot="role-type"][data-type-key="x_deal"]') as HTMLElement;
export const expand = (host: ParentNode, name: 'Fields' | 'Export') =>
  click(
    [...dealBox(host).querySelectorAll('button[aria-expanded="false"]')].find((b) =>
      b.textContent?.startsWith(name),
    ),
  );

export const openRuleRole = (host: ParentNode) => click(roleButton(host, ruleRole.key));

/** The control of one action of that record type. */
export const actionOf = (host: ParentNode, action: string) =>
  host.querySelector(
    `[data-slot="role-type"][data-type-key="x_deal"] [data-action="${action}"]`,
  ) as HTMLElement;
/** Chooses what the action reaches: `none`, `all`, `own` or `condition`. */
export const chooseReach = (host: ParentNode, action: string, reach: string) =>
  setValue(actionOf(host, action).querySelector('select'), reach);

/** Whether the builder offers to publish. */
export const mayPublish = (host: ParentNode): boolean => {
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Publish');
  if (!button) throw new Error('no Publish button');
  return !button.disabled;
};
export const discardDraft = async (host: ParentNode) => {
  await click([...host.querySelectorAll('button')].find((b) => b.textContent === 'Discard draft'));
  await settle();
};
