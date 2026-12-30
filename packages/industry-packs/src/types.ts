// The types of the pack format (design part 48, 4.1 and 10.4). Types only: nothing here runs, and
// a value of one of these types is trusted only after the check of a pack has accepted it. Later
// changes only add. Everything is read-only but `PackObject` and `PackFieldBody`.
import type { z } from 'zod';
import type { ICON_NAMES } from './icons.ts';
import type { CheckName, PackFieldType, PackIssueCode, UnitStateKey } from './lists.ts';

/** Language tag to text; `en` and `sv` are required in the names of a pack. */
export type LanguageMap = Readonly<Record<string, string>>;

// ---------- words ----------

/** The five forms of a word; each also starts a sentence, see `CapName`. */
export interface WordForms {
  /** "machine" */
  readonly one: string;
  /** "machines" */
  readonly many: string;
  /** "a machine" */
  readonly a: string;
  /** "the machine" */
  readonly the: string;
  /** "the machines" */
  readonly theMany: string;
}
export type FormName = keyof WordForms;
/** `oneCap`: the same form with a capital first letter, made by code and never given by a pack. */
export type CapName = `${FormName}Cap`;
export type WordView = Readonly<Record<FormName | CapName, string>>;
/** Word key to every form of it, in one language. */
export type Words = Readonly<Record<string, WordView>>;

// ---------- the pack ----------

export type IconName = (typeof ICON_NAMES)[number];

/** What the usage of a unit is counted in; null when it is not counted. */
export type Measure = 'distance' | 'hours' | 'count' | null;

export interface PackAi {
  /** What companies of this industry do, for the prompts of the AI. */
  readonly about: LanguageMap;
  /** Language tag to terms the AI does not use. */
  readonly avoid: Readonly<Record<string, readonly string[]>>;
}

/** Roles a company can give together. */
export interface PackRoleSet {
  readonly key: string;
  readonly name: LanguageMap;
  /** Each `<module>.<role key>`; `crm` stands for the base. */
  readonly roles: readonly string[];
}

export interface PackIdentifier {
  readonly key: string;
  readonly name: LanguageMap;
  /** The small grammar of a pattern, matched by our own code against the normalised value. */
  readonly pattern: string;
  /** A check digit by name; absent or null: none. */
  readonly check?: CheckName | null;
  /** Whether a camera may read it. */
  readonly scan: boolean;
  /** Not offered any more; stored values stay. */
  readonly retired?: boolean;
}

export interface PackClass {
  readonly key: string;
  readonly name: LanguageMap;
  readonly namePlural: LanguageMap;
  readonly icon: IconName;
  readonly measure: Measure;
  /** `km` or `mi` for distance, `h` for hours, a short text for count, null without a measure. */
  readonly measureUnit: string | null;
  /** Keys of the pack's identifiers a unit of this class can have. */
  readonly identifiers: readonly string[];
  /** The one of `identifiers` that names the unit. */
  readonly main: string | null;
  /** Keys of the pack's fields on a unit that this class shows. */
  readonly fields: readonly string[];
  /** Those of `fields` a unit needs before it can be ready or for sale. */
  readonly required: readonly string[];
  /** What may be shown in public: keys of `fields` and of `PUBLIC_UNIT_COLUMNS`. */
  readonly publicFields: readonly string[];
  /** Whether customers can have a unit of this class stored. */
  readonly storable: boolean;
  /** Not offered for new units; the units of the class stay. */
  readonly retired?: boolean;
}

export interface PackStates {
  /** The industry's own name of a state. */
  readonly words: Readonly<Partial<Record<UnitStateKey, LanguageMap>>>;
  /** States this industry does not use; never one of `FIXED_STATES`. */
  readonly hidden: readonly UnitStateKey[];
  /** Moves nobody can make, each from one state to another. */
  readonly forbidden: readonly (readonly [from: UnitStateKey, to: UnitStateKey])[];
}

export interface PackEquipment {
  readonly key: string;
  readonly name: LanguageMap;
  /** Key of the heading it stands under. */
  readonly group: string;
  /** Shown before the others. */
  readonly important: boolean;
  /** Not offered any more; units that have it keep it. */
  readonly retired?: boolean;
}

export interface PackUnit {
  readonly identifiers: readonly PackIdentifier[];
  readonly classes: readonly PackClass[];
  readonly states: PackStates;
  readonly equipment: readonly PackEquipment[];
}

export interface PackOption {
  readonly id: string;
  readonly label: LanguageMap;
  /** Not offered any more; records that hold it keep it. */
  readonly retired?: boolean;
}

export interface PackField {
  /** A UUID made once; the id of the field in the platform. */
  readonly id: string;
  /** Key of the record type it is added to. */
  readonly on: string;
  readonly key: string;
  readonly type: PackFieldType;
  readonly name: LanguageMap;
  readonly order: number;
  /** Key of the heading it stands under. */
  readonly group: string | null;
  /** For `choice` and `multiChoice` only. */
  readonly options?: readonly PackOption[];
  /** The unit of measure shown beside a number, for example "kW". */
  readonly unitOf: LanguageMap | null;
  readonly indexed?: boolean;
  /** Not offered any more; stored values stay. */
  readonly retired?: boolean;
}

/** An industry pack: data that gives a workspace its industry's words, classes and fields. */
export interface IndustryPack {
  readonly format: 1;
  /** Permanent; also the name of the file. */
  readonly key: string;
  /** Permanent, 2 to 5 letters: every key the pack defines begins with it and an underscore. */
  readonly prefix: string;
  readonly name: LanguageMap;
  readonly description: LanguageMap;
  /** Word key to language tag to the forms the pack gives; what is missing is filled in. */
  readonly words: Readonly<Record<string, Readonly<Record<string, Partial<WordForms>>>>>;
  readonly ai: PackAi;
  /** The trade whose playbook of the knowledge base fits. */
  readonly playbook: string | null;
  /** Keys of `MODULE_KEYS` this industry works with. */
  readonly modules: readonly string[];
  readonly roleSets: readonly PackRoleSet[];
  /** Null: this industry has no units. */
  readonly unit: PackUnit | null;
  readonly fields: readonly PackField[];
  /** Section key to its value; the schema of the section says what it holds. */
  readonly sections: Readonly<Record<string, unknown>>;
}

// ---------- the check ----------

export interface PackIssue {
  /** Where: `''` is the pack itself, else for example `unit.classes[0].icon`. */
  readonly path: string;
  readonly code: PackIssueCode;
  /** The code of another package's check, and only there. */
  readonly detail?: string;
}

/** What the sections of a pack may name, made from the pack itself. */
export interface PackRefs {
  readonly classes: readonly string[];
  readonly fields: readonly { readonly key: string; readonly on: string; readonly type: string }[];
  readonly identifiers: readonly string[];
  readonly languages: readonly string[];
}

/** One part of a pack that belongs to a module. */
export interface Section<T = unknown> {
  readonly key: string;
  readonly module: string;
  /** Made with the refs of the pack, so that a class or field that does not exist is refused. */
  readonly schema: (refs: PackRefs) => z.ZodType<T>;
  /** What counts without a pack or without this section. */
  readonly neutral: T;
}

/** What a pack needs to know of a module: read from the module's manifest by the caller. */
export interface ModuleRef {
  readonly key: string;
  /** Type id to neutral type key. */
  readonly types: Readonly<Record<string, string>>;
  /**
   * The types that take fields of a pack: type key to the **key** of that type's field that holds
   * the class of a unit, or null when it has none.
   */
  readonly extensible: Readonly<Record<string, { readonly class: string | null }>>;
  /** Role keys without the module in front. */
  readonly roles: readonly string[];
}

// ---------- objects for the platform ----------

/**
 * A field of a pack as an object of a layer. It has the shape of `ConfigObject` of the config
 * package, which this package may not import. Its members and lists are mutable in the type, because
 * a read-only list cannot be given where a `ConfigObject[]` is asked for.
 */
export interface PackObject {
  id: string;
  kind: 'field';
  key: string;
  rev: number;
  body: PackFieldBody;
}
export interface PackFieldBody {
  /** Id of the record type, from `ModuleRef.types`. */
  typeId: string;
  type: PackFieldType;
  name: LanguageMap;
  order: number;
  indexed?: boolean;
  options?: { id: string; label: LanguageMap }[];
  /** Made by our code from the classes that list the field, never a text of the pack. */
  showWhen?: { formula: string };
}
