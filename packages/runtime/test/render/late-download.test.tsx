// A file that is ready only after somebody else signed in (order 696): what the first person asked
// for is not saved in the second's browser, neither the CSV of a list nor the PDF of a page.
import {
  type BlockDefinition,
  createRegistry,
  registerStandardBlocks,
  useAction,
  useBlockRuntime,
} from '@erp/blocks';
import { useQueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CsvTools } from '../../../blocks/src/blocks/list/CsvTools.tsx';
import { itemType, row, TYPE } from '../../../blocks/test/list/helpers.tsx';
import { ME_KEY } from '../../src/data/keys.ts';
import {
  createRuntimeQueryClient,
  endOwnWork,
  followOwner,
  PageView,
  type RuntimeApi,
} from '../../src/index.ts';
import { deferred, fakeApi, meOf } from '../data/helpers.tsx';
import { config, type MountedApp, mountApp, nav, node, page, settle } from './helpers.tsx';

/** What happens while the PDF is made, after the last answer of the server. */
let whileDrawn: () => Promise<void> | void = () => {};
vi.mock('../../src/print/pdf.tsx', () => ({
  renderPdf: async () => {
    await whileDrawn();
    return new Blob(['%PDF-'], { type: 'application/pdf' });
  },
}));

const RECORD = row(7).id;
/** A reference of the record to another one: the print asks for its label once it has the record. */
const PARENT = '0190a2c4-0000-7000-8000-00000000c701';
const printed = () => ({ ...row(7), values: { ...row(7).values, [PARENT]: row(8).id } });
const settings = z.object({});
/** The export of a list's toolbar, a call of the import, and the print of the page. */
const tools: BlockDefinition<z.infer<typeof settings>> = {
  type: 'tools',
  version: 1,
  feature: 'core',
  settings,
  migrate: () => ({}),
  // What the page's print reads: one record.
  data: () => [{ source: 'records', kind: 'record', typeId: TYPE, id: RECORD }],
  print: () => ({ kind: 'text', text: 'x' }) as never,
  component: async () => ({
    default: () => {
      const { csv } = useBlockRuntime('tools');
      const { printPage } = useAction();
      importNow = () => csv?.importCsv({ typeId: TYPE, mode: 'create', dryRun: true, csv: 'x' });
      exportNow = () => csv?.exportCsv({ typeId: TYPE });
      return (
        <>
          {csv ? (
            <CsvTools
              csv={csv}
              typeId={TYPE}
              name="items"
              filter={undefined}
              sort={[]}
              canImport={false}
            />
          ) : null}
          <button type="button" data-slot="pdf" onClick={() => printPage?.()} />
        </>
      );
    },
  }),
};

let importNow: () => Promise<unknown> | undefined;
let exportNow: () => Promise<unknown> | undefined;
/** The files and exports that went out. */
let sent: string[];
let app: MountedApp | undefined;
let learnMe: (me: unknown) => Promise<void>;
/** The same with no wait, for a moment inside a press. */
let learnMeNow: (me: unknown) => void;
let saved: string[];
let exportCsv: ReturnType<typeof deferred<unknown>>;
let importCsv: ReturnType<typeof deferred<unknown>>;
let record: ReturnType<typeof deferred<unknown>>;
const member = (user: string) => ({
  ...meOf({ user }),
  features: ['core', 'records.csv', 'records.pdf'],
});

function Client() {
  const client = useQueryClient();
  learnMe = (me) => act(async () => void client.setQueryData(ME_KEY, me));
  learnMeNow = (me) => void client.setQueryData(ME_KEY, me);
  return null;
}

beforeEach(async () => {
  saved = [];
  whileDrawn = () => {};
  sent = [];
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
  [exportCsv, importCsv, record] = [deferred(), deferred(), deferred()];
  const fake = fakeApi();
  let user = 'u1';
  const api = {
    ...fake.api,
    me: { get: async () => member(user) },
    records: {
      ...fake.api.records,
      get: () => record.promise,
      labels: async () => {
        sent.push('labels');
        return {};
      },
      exportCsv: () => {
        sent.push('export');
        return exportCsv.promise;
      },
      importCsv: () => {
        sent.push('import');
        return importCsv.promise;
      },
    },
  } as unknown as RuntimeApi;
  const registry = createRegistry();
  registerStandardBlocks(registry);
  registry.register(tools);
  const cfg = {
    ...config([page('home', 'Home', node('tools'))], [nav('i', 'Home', 'home')]),
    recordTypes: [
      {
        ...itemType(),
        fields: [
          ...itemType().fields,
          {
            ...itemType().fields[0],
            id: PARENT,
            key: 'x_parent',
            type: 'reference',
            targetTypeId: TYPE,
          },
        ],
      } as ReturnType<typeof itemType>,
    ],
  };
  app = await mountApp(cfg, '/p/home', {
    api,
    registry,
    children: (
      <>
        <Client />
        <PageView />
      </>
    ),
  });
  secondSignsIn = async () => {
    user = 'u2';
    await learnMe(member('u2'));
    await settle();
  };
});
let secondSignsIn: () => Promise<void>;
afterEach(async () => {
  await app?.unmount();
  vi.restoreAllMocks();
});

const press = (slot: string) =>
  act(async () => (document.querySelector(`[data-slot="${slot}"]`) as HTMLElement).click());
const CSV = { csv: 'id\r\nof the first\r\n', rows: 1, truncated: true };

describe.each([
  ['the CSV of a list', 'csv-export', 'items.csv', () => exportCsv.resolve(CSV)],
  ['the PDF of a page', 'pdf', 'Home.pdf', () => record.resolve(row(7))],
])('%s', (_name, slot, file, answer) => {
  it('is saved for the person who asked for it', async () => {
    await press(slot);
    expect(saved).toEqual([]);
    await act(async () => answer());
    await settle();
    expect(saved).toEqual([file]);
  });

  it('is not saved once somebody else is signed in, and says nothing to them', async () => {
    await press(slot);
    await secondSignsIn();
    const before = app?.host.innerHTML;
    await act(async () => answer());
    await settle();
    expect(saved).toEqual([]);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(app?.host.innerHTML).toBe(before);
  });

  it('is saved for the second person when they ask for it themselves', async () => {
    await secondSignsIn();
    await press(slot);
    await act(async () => answer());
    await settle();
    expect(saved).toEqual([file]);
  });
});

it('a page is not printed when somebody else signs in while the file that prints still loads', async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await act(async () => {
    (document.querySelector('[data-slot="pdf"]') as HTMLElement).click();
    // An import never ends in the tick it begins in, however often the file was loaded before.
    learnMeNow(member('u2'));
  });
  await act(async () => record.resolve(printed()));
  await settle();
  expect(saved).toEqual([]);
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(sent).toEqual([]);
  expect(warned).not.toHaveBeenCalled();
});

it('a page is not saved when somebody else signs in while its PDF is made', async () => {
  const made = deferred<void>();
  let begun = false;
  whileDrawn = () => {
    begun = true;
    return made.promise;
  };
  await press('pdf');
  await act(async () => record.resolve(row(7)));
  await vi.waitFor(() => expect(begun).toBe(true));
  await secondSignsIn();
  await act(async () => made.resolve());
  await settle();
  expect(saved).toEqual([]);
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

it('the report of an import of the first person reaches nobody after', async () => {
  const asked = importNow() as Promise<unknown>;
  await secondSignsIn();
  importCsv.resolve({ dryRun: true, rows: 1, created: 1, updated: 0, failed: 0, errors: [] });
  await expect(asked).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
});

it('a refusal of what the first person asked for reaches nobody after either', async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const asked = importNow() as Promise<unknown>;
  await press('pdf');
  await secondSignsIn();
  const refusal = { code: 'VALIDATION', data: { issues: [{ path: 'row 3', code: 'A secret' }] } };
  importCsv.reject(refusal);
  await expect(asked).rejects.toMatchObject({ code: 'UNAUTHENTICATED', issues: undefined });
  await act(async () => record.reject(refusal));
  await settle();
  expect(warned).not.toHaveBeenCalled();
});

describe('what the first person began and goes on after somebody else signed in', () => {
  /** The import and the export as the screen of the first person holds them. */
  const heldByTheFirst = () => [importNow, exportNow] as const;
  const goOn = async (held: ReturnType<typeof heldByTheFirst>) => {
    const asked = held.map((send) => send() as Promise<unknown>);
    expect(sent).toEqual([]);
    for (const answer of asked) {
      await expect(answer).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    }
  };

  it('is not sent: the runtime learned it itself', async () => {
    const held = heldByTheFirst();
    await secondSignsIn();
    await goOn(held);
  });

  it('is not sent: the page is gone, and another client of the tab learned it', async () => {
    const held = heldByTheFirst();
    const shell = createRuntimeQueryClient();
    followOwner(shell);
    shell.setQueryData(ME_KEY, member('u1'));
    await app?.unmount();
    app = undefined;
    shell.setQueryData(ME_KEY, member('u2'));
    await goOn(held);
  });

  it('is not sent once the session has ended in this tab, whoever signs in next', async () => {
    const held = heldByTheFirst();
    await app?.unmount();
    app = undefined;
    endOwnWork();
    await goOn(held);
  });

  it('is sent for the person who is still signed in', async () => {
    void importNow();
    void exportNow();
    expect(sent).toEqual(['import', 'export']);
  });

  it('the print of a page asks for the labels only for the person who printed', async () => {
    await press('pdf');
    await act(async () => record.resolve(printed()));
    await settle();
    expect(sent).toEqual(['labels']);
    sent = [];
    record = deferred();
    await press('pdf');
    await secondSignsIn();
    await act(async () => record.resolve(printed()));
    await settle();
    expect(sent).toEqual([]);
  });
});
