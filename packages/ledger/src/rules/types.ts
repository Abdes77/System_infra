// The contract the posting rules share. Types only.
import type { EntryLine } from '../entry.ts';

/** Finds the account id of a role or of a tax code; `null` when the chart maps none. */
export interface AccountMap {
  role(key: string): string | null;
  taxAccount(
    taxCode: string,
    side: 'output' | 'input' | 'reverseOutput' | 'reverseInput',
  ): string | null;
}

/** Why a rule built no entry. */
export type RuleIssue =
  | { code: 'account_missing'; role?: string; taxCode?: string }
  | { code: 'source_unbalanced'; difference: number };

/** The lines a rule built, or the reason it could not. */
export type RuleResult = { ok: true; lines: EntryLine[] } | { ok: false; issue: RuleIssue };
