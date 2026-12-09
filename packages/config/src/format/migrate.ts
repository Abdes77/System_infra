// `migrateConfigDoc` and its migration table (configuration.md §11.2). Browser-safe.
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
} from '../contract.ts';
import { isPlain } from './issues.ts';

type Document = Record<string, unknown>;
/** The step from the format of its key to the next one; a pure function. */
type Migration = (doc: Document) => Document;

/**
 * Keyed by `schemaVersion`. Every format that has been published has an entry, so the keys are
 * also the list of known versions. The entry of `n` turns a document of format `n` into one of
 * format `n + 1`; the entry of the current format is never run and is the identity. A new format
 * adds its entry and turns the former current entry into the real step (§11.4).
 */
const MIGRATIONS: Record<number, Migration> = {
  // Format 2 only adds optional members, the kind `theme` and the action `openModal` (design
  // part 4, 2.2): a format-1 document is a format-2 document; the loop sets `schemaVersion`.
  1: (doc) => doc,
  2: (doc) => doc,
};

const refuse = (code: ConfigIssue['code']): ConfigFormatError =>
  new ConfigFormatError([{ path: 'schemaVersion', code }]);

/** Names the format of a stored document; throws as §4.1 says for one that has none we know. */
function versionOf(input: unknown): number {
  if (!isPlain(input)) throw refuse('invalid_shape');
  const version = input.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version)) throw refuse('invalid_shape');
  if (!Object.hasOwn(MIGRATIONS, version) || version > CONFIG_SCHEMA_VERSION) {
    throw refuse('unsupported_version');
  }
  return version;
}

/**
 * configuration.md §11.2: a stored document of any known `schemaVersion` in the current format.
 * A document of the current version is returned as it is; the input is never changed.
 */
export function migrateConfigDoc(input: unknown): ConfigDoc {
  let version = versionOf(input);
  let doc = input as Document;
  while (version < CONFIG_SCHEMA_VERSION) {
    const step = MIGRATIONS[version] as Migration;
    doc = { ...step(doc), schemaVersion: version + 1 };
    version += 1;
  }
  return doc as unknown as ConfigDoc;
}
