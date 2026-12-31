// What the pickers choose from, and where the errors of the form go. The caller (the builder
// page) fills the lookups from the configuration; the form never reads a server itself.
import type { ResolvedDataSource, ViewBody } from '@erp/config';
import type { LocalizedText } from '@erp/i18n';
import type { FieldTypeKey } from '@erp/records/model';
import { createContext, type ReactNode, useContext } from 'react';
import { type Path, pathKey } from './schema.ts';

/** A field of a record type, as the field picker needs it (a `ResolvedField` fits). */
export interface PickerField {
  id: string;
  type: FieldTypeKey;
  name: LocalizedText;
  options?: ReadonlyArray<{ id: string; label?: LocalizedText }> | undefined;
  /** `reference`: the record type the value points to. */
  targetTypeId?: string | undefined;
  /** How a computed field is calculated; a `read` one cannot be sorted, filtered or totalled. */
  mode?: 'save' | 'read' | 'job' | undefined;
  /** Whether the field has an index of its own. */
  indexed?: boolean | undefined;
  /** Not offered: hidden from the person, or not known to be shown. A stored one keeps its name. */
  hidden?: boolean | undefined;
}
/** A record type with its fields (a `ResolvedRecordType` fits). */
export interface PickerRecordType {
  id: string;
  name: LocalizedText;
  fields: readonly PickerField[];
}
/** A page of the configuration (a `ResolvedPage` fits). */
export interface PickerPage {
  id: string;
  title: LocalizedText;
}
/** A saved view of the draft, as the view picker needs it. */
export interface PickerView {
  id: string;
  key: string;
  name: LocalizedText;
  typeId: string;
  body: ViewBody;
}
/** A data source of the configuration (a `ResolvedDataSource` fits). */
export type PickerDataSource = Pick<ResolvedDataSource, 'id' | 'name' | 'params' | 'columns'>;
export interface FormLookups {
  recordTypes: readonly PickerRecordType[];
  pages: readonly PickerPage[];
  /** The data sources of the draft; none when absent. */
  dataSources?: readonly PickerDataSource[];
  /** The languages a language map may get a text in; `['en']` when absent. */
  languages?: readonly string[];
  /** The saved views of the draft; absent: saved views are not on. */
  views?: readonly PickerView[] | undefined;
  /** A line shown under the view picker. */
  viewsNote?: string | undefined;
}

const EMPTY: FormLookups = { recordTypes: [], pages: [] };
const LookupsContext = createContext<FormLookups>(EMPTY);

export function FormLookupsProvider({
  lookups,
  children,
}: {
  lookups: FormLookups;
  children: ReactNode;
}) {
  return <LookupsContext.Provider value={lookups}>{children}</LookupsContext.Provider>;
}
export const useLookups = (): FormLookups => useContext(LookupsContext);

/** The record type the nearest object above chose (`typeId`): the fields to pick from. */
const TypeScope = createContext<string | undefined>(undefined);
export const TypeScopeProvider = TypeScope.Provider;
export const useTypeScope = (): string | undefined => useContext(TypeScope);

/** The place the nearest object above chose (`on`), such as the page of a customer. */
const PlaceScope = createContext<string | undefined>(undefined);
export const PlaceScopeProvider = PlaceScope.Provider;
export const usePlaceScope = (): string | undefined => useContext(PlaceScope);

/** The data source the form's settings name (`dataSourceId`): its parameters and columns. */
const DataSourceScope = createContext<string | undefined>(undefined);
export const DataSourceScopeProvider = DataSourceScope.Provider;
export const useDataSourceScope = (): string | undefined => useContext(DataSourceScope);

/** Which field types a field picker offers, by the tail of its `x-label` or the full key. */
const FieldTypes = createContext<Readonly<Record<string, readonly FieldTypeKey[]>>>({});
export const FieldTypesProvider = FieldTypes.Provider;
export const useFieldTypes = () => useContext(FieldTypes);

/** Validation messages by path. */
export type ErrorMap = ReadonlyMap<string, readonly string[]>;
const Errors = createContext<ErrorMap>(new Map());
export const ErrorsProvider = Errors.Provider;

/** The messages at `path`; with `nested`, also those below it (for editors that own a subtree). */
export function useErrors(path: Path, nested = false): readonly string[] {
  const map = useContext(Errors);
  const key = pathKey(path);
  const out: string[] = [];
  for (const [k, messages] of map) {
    if (k === key || (nested && (key === '' || k.startsWith(`${key}.`)))) out.push(...messages);
  }
  return out;
}
