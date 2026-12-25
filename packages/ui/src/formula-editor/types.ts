/** One problem of a formula; `from` and `to` are UTF-16 offsets in its text. */
export interface FormulaIssueView {
  code: string;
  from?: number;
  to?: number;
  name?: string;
}

export interface FormulaCheckResult {
  ok: boolean;
  issues: readonly FormulaIssueView[];
  resultType?: unknown;
  mode?: 'save' | 'read' | 'job';
  expr?: unknown;
}

export interface FormulaFunction {
  name: string;
  params: readonly string[];
  returns: string;
  volatile: boolean;
}

export interface FormulaName {
  name: string;
  label: string;
  kind: 'field' | 'system' | 'relation' | 'reverse' | 'variable';
  options?: readonly { id: string; label: string }[];
  children?: () => readonly FormulaName[];
}

export interface FormulaEditorProps {
  id?: string;
  label: string;
  hint?: string;
  value: string;
  onChange(value: string): void;
  names: readonly FormulaName[];
  functions: readonly FormulaFunction[];
  /** Either the editor checks, or the caller hands the issues it has (`issues`). */
  check?(formula: string): Promise<FormulaCheckResult>;
  /** Another value checks the same text again (field type, stored). */
  checkKey?: string;
  issues?: readonly FormulaIssueView[];
  /** null while the text is empty, unchecked or being checked. */
  onResult?(result: FormulaCheckResult | null): void;
  debounceMs?: number; // 300
  maxLength?: number; // 4000
  disabled?: boolean;
}
