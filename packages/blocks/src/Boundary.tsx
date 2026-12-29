// Renders one block node: looks the type up in the registry, hides a block whose feature the
// tenant lacks, migrates the stored settings and loads the component lazily. An unknown type, a
// failed migration, a failed chunk load and a render error each show a placeholder; the rest of
// the page keeps working (docs/ARCHITECTURE.md §9).
import { useTranslation } from '@erp/i18n';
import {
  Component,
  type ComponentType,
  type ErrorInfo,
  type LazyExoticComponent,
  lazy,
  type ReactNode,
  Suspense,
  useContext,
  useMemo,
  useRef,
} from 'react';
import type { AnyBlockDefinition, BlockNode, BlockProps, EventPayload } from './contract.ts';
import { useBlockRuntime, usePageScope } from './hooks.ts';
import type { PanelView } from './panels.ts';
import { BlockMigrationError, type BlockRegistry, migrateNode } from './registry.ts';
import { ShowOnlyContext } from './show-only.ts';

export type PlaceholderReason = 'unknown' | 'migrate' | 'chunk' | 'render';

const MESSAGE_KEYS: Record<PlaceholderReason, string> = {
  unknown: 'blockUnknown',
  migrate: 'blockMigrate',
  chunk: 'blockLoad',
  render: 'blockRender',
};

/** Stands in for a block that cannot be shown; text from the `shell` catalog. */
export function BlockPlaceholder({ reason, type }: { reason: PlaceholderReason; type: string }) {
  const { t } = useTranslation('shell');
  return (
    <div
      role="note"
      data-slot="block-placeholder"
      data-reason={reason}
      data-block-type={type}
      className="rounded-md border border-dashed p-3 text-sm text-muted-foreground"
    >
      {t(MESSAGE_KEYS[reason], { type })}
    </div>
  );
}

/** The lazy component of a definition could not be loaded. */
export class BlockChunkError extends Error {
  constructor(
    readonly type: string,
    cause: unknown,
  ) {
    super(`block "${type}": its component could not be loaded`, { cause });
    this.name = 'BlockChunkError';
  }
}

type BlockComponent = ComponentType<BlockProps<unknown>>;
type LazyBlock = LazyExoticComponent<BlockComponent>;
const lazyComponents = new WeakMap<AnyBlockDefinition, LazyBlock>();
/** The components that have been loaded: a block of one of these renders without suspending. */
const loadedComponents = new WeakMap<AnyBlockDefinition, BlockComponent>();
const pending = new WeakMap<AnyBlockDefinition, Promise<BlockComponent>>();

/** Loads the component of a definition once; a failed load is forgotten so a later call retries. */
function load(def: AnyBlockDefinition): Promise<BlockComponent> {
  let found = pending.get(def);
  if (!found) {
    found = (async () => {
      try {
        const loaded = await def.component();
        if (
          !loaded ||
          (typeof loaded.default !== 'function' && typeof loaded.default !== 'object')
        ) {
          throw new Error('the chunk has no default export');
        }
        loadedComponents.set(def, loaded.default as BlockComponent);
        return loaded.default as BlockComponent;
      } catch (e) {
        pending.delete(def);
        lazyComponents.delete(def);
        throw new BlockChunkError(def.type, e);
      }
    })();
    pending.set(def, found);
  }
  return found;
}

/**
 * Starts loading the component of a block type ahead of its first render, for a page that is
 * about to open. Once it has loaded, the block renders at once: React holds back content that
 * follows a fallback for up to 300 ms, which a block that is already loaded never has to wait.
 * Never rejects; a failed load shows its placeholder when the block is rendered.
 */
export function preloadBlock(def: AnyBlockDefinition): void {
  load(def).catch(() => {});
}

/**
 * The awaitable form of `preloadBlock`, for a route that waits for a page's blocks before it shows
 * the page: resolves once the component has loaded, or once its load failed (never rejects; a
 * failed load shows its placeholder when the block is rendered, and the next render tries again).
 */
export function loadBlock(def: AnyBlockDefinition): Promise<void> {
  return load(def).then(
    () => {},
    () => {},
  );
}

/**
 * Whether the block has anything to show this person: the one place that asks a definition's
 * `shown`. Never throws. True without `shown`, and true when the settings cannot be migrated or
 * `shown` throws, so that the block shows its own placeholder instead of vanishing.
 */
export function blockShown(def: AnyBlockDefinition, node: BlockNode, view: PanelView): boolean {
  if (!def.shown) return true;
  let settings: unknown;
  try {
    settings = migrateNode(def, node).settings;
  } catch {
    // The boundary reports it and shows the placeholder.
    return true;
  }
  try {
    return def.shown(settings, view);
  } catch {
    // Without the error: it may quote the settings, which on a made screen are its writer's text.
    console.warn(`block "${def.type}": shown failed; the block is drawn`);
    return true;
  }
}

/** One lazy component per definition; a failed load is forgotten so a later mount retries. */
function lazyComponent(def: AnyBlockDefinition): LazyBlock {
  let found = lazyComponents.get(def);
  if (!found) {
    found = lazy(async () => ({ default: await load(def) }));
    lazyComponents.set(def, found);
  }
  return found;
}

interface CatchProps {
  type: string;
  node: BlockNode;
  children: ReactNode;
}
interface CatchState {
  error: unknown;
  node: BlockNode | null;
}

/** Turns a failed chunk load or a render error below it into a placeholder. */
class BlockErrorBoundary extends Component<CatchProps, CatchState> {
  override state: CatchState = { error: null, node: null };

  static getDerivedStateFromError(error: unknown): Partial<CatchState> {
    return { error: error ?? new Error('unknown render error') };
  }

  static getDerivedStateFromProps(
    props: CatchProps,
    state: CatchState,
  ): Partial<CatchState> | null {
    // A changed node (new settings, another page) gets a fresh attempt.
    if (state.node !== props.node) return { node: props.node, error: null };
    return null;
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`block "${this.props.type}" failed`, error, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.error) {
      const reason = this.state.error instanceof BlockChunkError ? 'chunk' : 'render';
      return <BlockPlaceholder reason={reason} type={this.props.type} />;
    }
    return this.props.children;
  }
}

const noEmit = () => {};

export interface BlockBoundaryProps {
  registry: BlockRegistry;
  node: BlockNode;
  /** Fires an event of the node; the runtime runs the action bound to it in `on`. */
  emit?: (event: string, payload?: EventPayload) => void;
  /** Whether an action is bound to this event of the node; absent means yes (`BlockProps.leads`). */
  leads?: (event: string) => boolean;
  /** The rendered child blocks (`slots: 'children'`). */
  children?: ReactNode;
  /** The rendered blocks of each named slot. */
  slots?: Readonly<Record<string, ReactNode>>;
  /** Shown while the component's chunk loads. */
  loading?: ReactNode;
}

/**
 * One block node. Renders nothing at all, and loads no chunk, when the block's feature is not
 * among the tenant's features (read from `BlockRuntimeContext`) or its `shown` says no.
 */
export function BlockBoundary(props: BlockBoundaryProps) {
  const runtime = useBlockRuntime('BlockBoundary');
  const def = props.registry.get(props.node.type);
  if (!def) return <BlockPlaceholder reason="unknown" type={props.node.type} />;
  if (!runtime.features.includes(def.feature)) return null;
  if (def.shown) return <AskedBlock {...props} def={def} />;
  return <KnownBlock {...props} def={def} />;
}

/** A block with `shown`: only such a block reads the page scope before it is drawn. */
function AskedBlock(props: BlockBoundaryProps & { def: AnyBlockDefinition }) {
  const { def, node } = props;
  const { features } = useBlockRuntime('BlockBoundary');
  const { recordTypes } = usePageScope();
  const shown = useMemo(
    () => blockShown(def, node, { features, recordTypes }),
    [def, node, features, recordTypes],
  );
  return shown ? <KnownBlock {...props} /> : null;
}

/**
 * The component of a definition for one mounted block. A block drawn first through the lazy
 * component keeps it: the loaded component in its place would be another element type, so the next
 * drawing would mount the block anew, lose its state and ask for its data a second time. A lazy
 * component whose load failed is forgotten (`load`) and replaced.
 */
function useBlockComponent(def: AnyBlockDefinition): LazyBlock | BlockComponent {
  const held = useRef<{ def: AnyBlockDefinition; Block: LazyBlock | BlockComponent }>(null);
  const loaded = loadedComponents.get(def);
  const now = held.current;
  if (now?.def === def && (now.Block === loaded || now.Block === lazyComponents.get(def))) {
    return now.Block;
  }
  const Block = loaded ?? lazyComponent(def);
  held.current = { def, Block };
  return Block;
}

function KnownBlock({
  def,
  node,
  emit = noEmit,
  leads,
  children,
  slots,
  loading,
}: BlockBoundaryProps & { def: AnyBlockDefinition }) {
  const showOnly = useContext(ShowOnlyContext);
  const migrated = useMemo(() => {
    try {
      return { ok: true as const, node: migrateNode(def, node) };
    } catch (error) {
      return { ok: false as const, error };
    }
  }, [def, node]);
  const Block = useBlockComponent(def);
  if (!migrated.ok) {
    // The error names members and keys of the settings; those of a made screen are its writer's text.
    const { error } = migrated;
    const reason = error instanceof BlockMigrationError ? error.reason : 'migrate';
    console.warn(showOnly ? `block "${def.type}": its settings were refused (${reason})` : error);
    return <BlockPlaceholder reason="migrate" type={def.type} />;
  }
  return (
    <BlockErrorBoundary type={def.type} node={node}>
      <Suspense
        fallback={loading ?? <div data-slot="block-loading" aria-busy="true" className="min-h-8" />}
      >
        <Block
          id={node.id}
          settings={migrated.node.settings}
          emit={emit}
          {...(leads ? { leads } : {})}
          slots={slots}
        >
          {children}
        </Block>
      </Suspense>
    </BlockErrorBoundary>
  );
}
