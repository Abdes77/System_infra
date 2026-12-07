// The block registry and what works on a stored node with its definition: the settings form
// schema and the migration of old settings (docs/ARCHITECTURE.md §9). Each app composes its own
// registry: the client the standard blocks, the admin app the standard and the staff blocks.
import { z } from 'zod';
import {
  type AnyBlockDefinition,
  type BlockDefinition,
  BlockDefinitionError,
  type BlockNode,
  defineBlock,
} from './contract.ts';

export interface BlockRegistry {
  /** Adds a block type; refuses an invalid definition and a type registered before. */
  register(def: AnyBlockDefinition): void;
  get(type: string): AnyBlockDefinition | undefined;
  /** Every registered definition, ordered by type. */
  list(): AnyBlockDefinition[];
}

export function createRegistry(): BlockRegistry {
  const types = new Map<string, AnyBlockDefinition>();
  return {
    register(def) {
      defineBlock(def);
      if (types.has(def.type)) {
        throw new BlockDefinitionError(def.type, 'is registered twice');
      }
      types.set(def.type, def);
    },
    get(type) {
      return types.get(type);
    },
    list() {
      return [...types.values()].sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : 0));
    },
  };
}

/**
 * The JSON Schema of a block's settings, the input of the generated settings form. Metadata set
 * with `.meta()` (`title`, `description`, `x-widget`) is kept.
 */
export function settingsJsonSchema(def: AnyBlockDefinition): Record<string, unknown> {
  return z.toJSONSchema(def.settings, { io: 'input', unrepresentable: 'any' }) as Record<
    string,
    unknown
  >;
}

export type BlockMigrationReason = 'newer' | 'migrate' | 'invalid';

/** Stored settings that cannot be brought to the block's current version. */
export class BlockMigrationError extends Error {
  constructor(
    readonly type: string,
    readonly reason: BlockMigrationReason,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(`block "${type}": ${message}`, options);
    this.name = 'BlockMigrationError';
  }
}

/** A node whose settings are of the block's current version and valid. */
export type MigratedNode<S> = Omit<BlockNode, 'v' | 'settings'> & { v: number; settings: S };

/**
 * Brings a stored node to the block's current version: runs `migrate` when the stored `v` is
 * older, then validates the settings with the block's schema. Throws `BlockMigrationError` for a
 * `v` newer than the block knows, a `migrate` that throws, or settings the schema refuses. Pure:
 * the stored node is not changed.
 */
export function migrateNode<S>(def: BlockDefinition<S>, node: BlockNode): MigratedNode<S> {
  if (!Number.isInteger(node.v) || node.v < 1 || node.v > def.version) {
    throw new BlockMigrationError(
      def.type,
      'newer',
      `settings of version ${node.v} cannot be read by version ${def.version}`,
    );
  }
  let settings: unknown = node.settings;
  if (node.v < def.version) {
    try {
      settings = def.migrate(structuredClone(node.settings), node.v);
    } catch (e) {
      throw new BlockMigrationError(
        def.type,
        'migrate',
        `migrating settings from version ${node.v} failed`,
        { cause: e },
      );
    }
  }
  const parsed = def.settings.safeParse(settings);
  if (!parsed.success) {
    throw new BlockMigrationError(
      def.type,
      'invalid',
      `settings do not match version ${def.version}: ${parsed.error.message}`,
      { cause: parsed.error },
    );
  }
  return { ...node, v: def.version, settings: parsed.data };
}
