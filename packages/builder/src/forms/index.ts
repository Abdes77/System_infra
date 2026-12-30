// The settings form and the editors it is made of (S058). Used by the page editor and the admin app.
export { ACTION_DOS, ActionEditor, type ActionEditorProps, newAction } from './ActionEditor.tsx';
export {
  type ErrorMap,
  type FormLookups,
  FormLookupsProvider,
  type PickerDataSource,
  type PickerField,
  type PickerPage,
  type PickerRecordType,
  type PickerView,
  PlaceScopeProvider,
  TypeScopeProvider,
} from './context.tsx';
export { DataSourcePicker } from './data-source.tsx';
export { ExprEditor, type ExprEditorProps } from './ExprEditor.tsx';
export { ExprWithFormula } from './ExprWithFormula.tsx';
export { exprToQuery, parseExprText, queryToExpr, type RuleField } from './expr-rules.ts';
export { ListEditor, type ListEditorProps } from './ListEditor.tsx';
export { LocalizedTextEditor, type LocalizedTextEditorProps } from './LocalizedTextEditor.tsx';
export {
  LiteralInput,
  type LiteralKind,
  OperandEditor,
  type OperandEditorProps,
  type OperandKindOption,
} from './OperandEditor.tsx';
export {
  FieldListPicker,
  type FieldListPickerProps,
  FieldPicker,
  type FieldPickerProps,
  PagePicker,
  RecordPanelListPicker,
  type RecordPanelListPickerProps,
  RecordPanelPicker,
  type RecordPanelPickerProps,
  RecordTypePicker,
  ViewPicker,
  type ViewPickerProps,
} from './pickers.tsx';
export {
  matchRoles,
  ROLE_PICKER_PAGE,
  RolePicker,
  type RolePickerProps,
  type RolePickerRole,
} from './RolePicker.tsx';
export {
  errorMap,
  SettingsForm,
  type SettingsFormProps,
  STANDARD_FIELD_TYPES,
} from './SettingsForm.tsx';
export { defaultValueOf, emptySettings, type WidgetKind, widgetOf } from './schema.ts';
