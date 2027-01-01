// A screen the assistant made (`ScreenDoc`), drawn inside a running app as a page is: its title and
// its blocks, reading through their hooks with the viewer's own rights. It shows and does not act.
// Three walls hold that, whatever stands in the document: the record types allow no create, update
// or delete, so the blocks offer none; the open page's action runner does nothing; and the block
// runtime keeps only its reads. What a node of a screen does not have (events, conditions, roles) is
// not passed on. The caller asks `screens.check` first; nothing here judges a screen.
import { SCREEN_BLOCKS, type ScreenDoc } from '@erp/api-contract/screen';
import {
  type ActionRunner,
  type BlockRegistry,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  ShowOnlyContext,
  useBlockRuntime,
} from '@erp/blocks';
import type { BlockNode, PageVariable, ResolvedConfig, ResolvedPage } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { type ReactNode, useMemo } from 'react';
import { RuntimeDataError } from '../data/index.ts';
import { BlockTree } from './BlockTree.tsx';
import { PageCtx, RuntimeCtx, type RuntimeShared, useOpenPage, useRuntime } from './context.tsx';
import { OpenPageProvider } from './OpenPageProvider.tsx';

const refuse = (): Promise<never> =>
  Promise.reject(new RuntimeDataError('FORBIDDEN', 'A screen only shows'));

/** Runs nothing and saves nothing; without `printPage` the blocks offer no print. */
const SHOW_ONLY_RUNNER: ActionRunner = {
  run: async () => {},
  createRecord: refuse,
  updateRecord: refuse,
  removeRecord: refuse,
};

const DENIED = { allow: false } as const;

/** The configuration as a person sees it who may read the same and change nothing. */
function readingConfig(config: ResolvedConfig): ResolvedConfig {
  return {
    ...config,
    recordTypes: config.recordTypes.map((type) => ({
      ...type,
      access: { ...type.access, create: DENIED, update: DENIED, delete: DENIED },
    })),
  };
}

/** The app's registry with the block types of a screen only; any other type is unknown in it. */
function screenRegistry(registry: BlockRegistry): BlockRegistry {
  const out = createRegistry();
  for (const type of SCREEN_BLOCKS) {
    const def = registry.get(type);
    if (def) out.register(def);
  }
  return out;
}

/**
 * The reads of the block runtime, named one by one: what is added to the runtime later stays out
 * until someone decides that it only reads. `useAction` answers with the open page's runner.
 */
function readingRuntime(rt: BlockRuntime): BlockRuntime {
  return {
    features: rt.features,
    useRecords: rt.useRecords,
    useRecord: rt.useRecord,
    useTotals: rt.useTotals,
    useLabels: rt.useLabels,
    useAction: rt.useAction,
    usePageScope: rt.usePageScope,
    ...(rt.views ? { views: rt.views } : {}),
    ...(rt.csv ? { csv: { exportCsv: rt.csv.exportCsv, importCsv: refuse } } : {}),
    ...(rt.useMoney ? { useMoney: rt.useMoney } : {}),
    ...(rt.people ? { people: rt.people } : {}),
    ...(rt.orgUnits ? { orgUnits: rt.orgUnits } : {}),
    ...(rt.formulas ? { formulas: rt.formulas } : {}),
  };
}

/**
 * The tree with the members a screen has and no other. A condition would let the writer show a block
 * to some viewers only, and one that cannot be evaluated is written into a warning with its text.
 */
function screenNode({ id, type, v, settings, children, slots }: BlockNode): BlockNode {
  return {
    id,
    type,
    v,
    settings,
    ...(children && { children: children.map(screenNode) }),
    ...(slots && {
      slots: Object.fromEntries(
        Object.entries(slots).map(([name, nodes]) => [name, nodes.map(screenNode)]),
      ),
    }),
  };
}

/** One variable for each tabs block of the tree: it holds the open tab. */
function tabVariables(root: BlockNode): PageVariable[] {
  const out: PageVariable[] = [];
  const visit = (node: BlockNode) => {
    const name = node.type === 'tabs' ? node.settings.variable : undefined;
    if (typeof name === 'string') out.push({ name, type: 'text' });
    for (const child of node.children ?? []) visit(child);
    for (const nodes of Object.values(node.slots ?? {})) for (const child of nodes) visit(child);
  };
  visit(root);
  return out;
}

/** The key is the id, not the title: it is written into warnings. */
function pageOf(screen: ScreenDoc): ResolvedPage {
  const { title } = screen;
  const root = screenNode(screen.root);
  return {
    id: root.id,
    key: root.id,
    title: { en: title },
    params: [],
    vars: tabVariables(root),
    root,
  };
}

/** The open page of the provider above, with the runner that does nothing. */
function ShowOnlyPage({ children }: { children: ReactNode }) {
  const page = useOpenPage('AnswerScreen');
  const shown = useMemo(() => ({ ...page, runner: SHOW_ONLY_RUNNER }), [page]);
  return <PageCtx.Provider value={shown}>{children}</PageCtx.Provider>;
}

const NO_PARAMS = {};

export interface AnswerScreenProps {
  screen: ScreenDoc;
}

export default function AnswerScreen({ screen }: AnswerScreenProps) {
  const rt = useRuntime('AnswerScreen');
  const blocks = useBlockRuntime('AnswerScreen');
  const { i18n } = useTranslation();
  const config = useMemo(() => readingConfig(rt.config), [rt.config]);
  const registry = useMemo(() => screenRegistry(rt.registry), [rt.registry]);
  const shared = useMemo<RuntimeShared>(() => {
    // The assistant made the screen, also where it stands on a page that ships with the app.
    const { ours: _, ...app } = rt;
    return { ...app, config, registry };
  }, [rt, config, registry]);
  const reading = useMemo(() => readingRuntime(blocks), [blocks]);
  const page = useMemo(() => pageOf(screen), [screen]);
  const title = text(page.title, i18n.language);
  return (
    <ShowOnlyContext.Provider value={true}>
      <RuntimeCtx.Provider value={shared}>
        <BlockRuntimeContext.Provider value={reading}>
          <OpenPageProvider key={page.id} page={page} params={NO_PARAMS}>
            <ShowOnlyPage>
              <article data-slot="answer-screen" className="flex flex-col gap-4">
                {title.trim() ? <h1 className="text-xl font-semibold">{title}</h1> : null}
                <BlockTree node={page.root} />
              </article>
            </ShowOnlyPage>
          </OpenPageProvider>
        </BlockRuntimeContext.Provider>
      </RuntimeCtx.Provider>
    </ShowOnlyContext.Provider>
  );
}
