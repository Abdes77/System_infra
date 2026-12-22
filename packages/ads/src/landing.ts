import type { AdsPlatform } from './model.ts';

export type ClickIdName =
  | 'gclid'
  | 'gbraid'
  | 'wbraid'
  | 'fbclid'
  | 'msclkid'
  | 'ttclid'
  | 'li_fat_id';

export interface Landing {
  clickIds: Partial<Record<ClickIdName, string>>;
  utm: Partial<Record<'source' | 'medium' | 'campaign' | 'term' | 'content', string>>;
  platform: AdsPlatform | null;
  /** From utm_content, when it has the shape of a marker. */
  marker: string | null;
}
