// What the AI task `ads.text` takes and gives (design docs/design/part-41.md 14.7, word for word).
import type { AdsPlatform, AdText, Category, TextFacts, TextIssue, TextKind } from '@erp/ads-text';

export interface AdsTextInput {
  platform: AdsPlatform;
  textKind: TextKind;
  language: string;
  categories: Category[];
  goal: 'leads' | 'calls' | 'sales' | 'visits';
  business: { name: string; what: string; where: string; tone: string | null };
  offer: string | null;
  audience: string;
  /** Search only. */
  keywords: string[];
  facts: TextFacts;
  /** Texts not to repeat, with what tests said. */
  earlier: { text: AdText; verdict: 'better' | 'worse' | 'unknown' }[];
  /** 1 to 3. */
  variants: number;
}

export type AdsTextOutput =
  | { ok: true; texts: { text: AdText; tries: number; warnings: TextIssue[] }[] }
  | {
      ok: false;
      reason: 'ai_off' | 'allowance' | 'refused' | 'not_valid';
      issues: TextIssue[];
    };
