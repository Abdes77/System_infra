// The roles and versions sections on a memory source (see ../schema-editor/helpers.tsx).
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { act } from 'react';
import { vi } from 'vitest';
import { Builder, type BuilderApi, type VersionEntry } from '../../src/index.tsx';
import { mount } from '../forms/helpers.tsx';
import { memorySource, settle } from '../schema-editor/helpers.tsx';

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
) {
  const view = mount();
  const api = { me: { get: vi.fn(async () => ({ features })) }, builder: {} };
  await view.render(
    <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
  );
  await settle();
  const tab = [...view.host.querySelectorAll('nav button')].find(
    (b) => b.textContent === section,
  ) as HTMLElement;
  await act(async () => tab.click());
  await settle();
  return { view, host: view.host, source };
}

export const select = (host: ParentNode, label: string) =>
  host.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;
export const roleButton = (host: ParentNode, key: string) =>
  host.querySelector(`[data-slot="role-list"] [data-role-key="${key}"]`) as HTMLElement;
