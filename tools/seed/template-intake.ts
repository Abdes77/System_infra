// The import data of a template, `<folder>/intake/` (design part 40, M15): which field holds which
// general concept (`concepts.json`), the profiles of known systems (`profiles/*.json`), and the
// template's record types as `@erp/intake` wants them.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  type ConfigDoc,
  effectiveConfig,
  parseConfigDoc,
  toSchemaView,
} from '../../packages/config/src/index.ts';
import {
  type Profile,
  profileSchema,
  type TargetField,
  type TargetType,
} from '../../packages/intake/src/index.ts';
import { readTemplate } from './templates.mjs';

/** Record type key -> field key -> the concepts of the header dictionary the field holds. */
export interface ConceptBindings {
  version: 1;
  types: Record<string, Record<string, string[]>>;
}

/** Every field type an import target may have; a field of another type is no target. */
const TARGET_TYPES: Record<TargetField['type'], true> = {
  text: true,
  longText: true,
  number: true,
  money: true,
  date: true,
  dateTime: true,
  boolean: true,
  choice: true,
  multiChoice: true,
  reference: true,
  user: true,
  email: true,
  phone: true,
  url: true,
  multiReference: true,
  attachment: true,
  orgUnit: true,
  legalEntity: true,
};

const isTargetType = (type: string): type is TargetField['type'] =>
  Object.hasOwn(TARGET_TYPES, type);

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file}: ${messageOf(error)}`);
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Checked by hand: `zod` is a dependency of packages and cannot be imported from `tools/`. */
function readConcepts(file: string): ConceptBindings {
  const refuse = (path: string, message: string): never => {
    throw new Error(`${file}: ${path}: ${message}`);
  };
  const objectAt = (value: unknown, path: string): Record<string, unknown> =>
    isObject(value) ? value : refuse(path, 'not an object');

  const root = objectAt(readJson(file), 'the file');
  for (const key of Object.keys(root)) {
    if (key !== 'version' && key !== 'types') refuse(key, 'an unknown member');
  }
  if (root.version !== 1) refuse('version', 'not 1');
  const types = objectAt(root.types, 'types');
  for (const [type, value] of Object.entries(types)) {
    for (const [field, concepts] of Object.entries(objectAt(value, `types.${type}`))) {
      const path = `types.${type}.${field}`;
      if (!Array.isArray(concepts) || concepts.length === 0) {
        refuse(path, 'not a list of at least one concept');
      } else {
        concepts.forEach((concept: unknown, c) => {
          if (typeof concept !== 'string' || concept === '') refuse(`${path}.${c}`, 'not a text');
        });
      }
    }
  }
  return { version: 1, types: types as ConceptBindings['types'] };
}

function readProfile(file: string): Profile {
  const result = profileSchema.safeParse(readJson(file));
  if (!result.success) {
    const issues = result.error.issues.map(
      ({ path, message }) => `${path.join('.') || 'the file'}: ${message}`,
    );
    throw new Error(`${file}: ${issues.join('; ')}`);
  }
  if (result.data.id !== basename(file, '.json')) {
    throw new Error(`${file}: id: ${result.data.id} is not the name of the file`);
  }
  return result.data;
}

/**
 * The bindings and the profiles (by id) of a template folder. An error names the file and the
 * path in it. Other files of the `intake` folder are not looked at.
 */
export function readIntake(folder: string): { concepts: ConceptBindings; profiles: Profile[] } {
  const concepts = readConcepts(join(folder, 'intake', 'concepts.json'));
  const dir = join(folder, 'intake', 'profiles');
  const files = existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith('.json')) : [];
  const profiles = files
    .map((file) => readProfile(join(dir, file)))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  return { concepts, profiles };
}

/** Every record type of a template folder as an import target, with the concepts of its fields. */
export function targetsOf(folder: string): TargetType[] {
  const template = readTemplate(folder) as { id: string; doc: ConfigDoc };
  const doc = parseConfigDoc(template.doc);
  const effective = effectiveConfig({
    layers: [{ templateId: template.id, version: 1, doc }],
    doc: { schemaVersion: doc.schemaVersion, objects: [] },
  });
  const { types } = toSchemaView(effective);
  const { concepts } = readIntake(folder);

  // The schema has no names: they are taken from the objects it was made of.
  const labels = new Map<string, string[]>();
  const options = new Map<string, NonNullable<TargetField['options']>>();
  const labelsOf = (name: object): string[] => [...new Set<string>(Object.values(name))];
  for (const object of effective.objects) {
    if (object.kind !== 'record_type' && object.kind !== 'field') continue;
    labels.set(object.id, labelsOf(object.body.name));
    if (object.kind === 'field' && object.body.options) {
      const list = object.body.options.map(({ id, label }) => ({ id, labels: labelsOf(label) }));
      options.set(object.id, list);
    }
  }
  const typeKeys = new Map(types.map(({ id, key }) => [id, key]));

  return types.map((type): TargetType => {
    const bound = new Map(
      Object.entries(new Map(Object.entries(concepts.types)).get(type.key) ?? {}),
    );
    const fields = type.fields.flatMap((field): TargetField[] => {
      const { type } = field;
      if (!isTargetType(type)) return [];
      const fieldOptions = options.get(field.id);
      const referenceTo = typeKeys.get(field.targetTypeId ?? '');
      const fieldConcepts = bound.get(field.key);
      const target: TargetField = {
        key: field.key,
        labels: labels.get(field.id) ?? [],
        type,
        // What the store fills in by itself, no import has to bring.
        required: field.required === true && field.defaultValue === undefined,
        writable: field.computed === undefined && field.autoNumber === undefined,
        indexed: field.indexed === true,
        ...(fieldOptions && { options: fieldOptions }),
        ...(referenceTo !== undefined && { referenceTo }),
        ...(fieldConcepts && { concepts: fieldConcepts }),
      };
      return [target];
    });
    return { key: type.key, labels: labels.get(type.id) ?? [], fields };
  });
}
