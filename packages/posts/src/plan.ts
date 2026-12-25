export interface PlanEntry {
  id: string;
  /** The kind it is for. */
  kind: string;
  /** Answers by key of an ask. Money as whole minor units and currency: '199900 SEK'. */
  values: Readonly<Record<string, string>>;
  /** UTC instant. */
  endsAt: string;
  by: string;
  at: string;
}
export interface PlanDoc {
  format: 1;
  id: string;
  /** IANA name. */
  timeZone: string;
  language: string;
  kinds: readonly { key: string; weight: number }[];
  /** Channel ids. */
  channels: readonly string[];
  /** 1 to 14, for each week from Monday in the plan's zone. */
  perWeek: number;
  /** 1 Monday to 7 Sunday. */
  days: readonly (1 | 2 | 3 | 4 | 5 | 6 | 7)[];
  /** Wall time 'HH:MM', both inclusive, `from` not after `to`; the same twice is one fixed minute. */
  hours: { from: string; to: string };
  entries: readonly PlanEntry[];
  pictureWords: { words: string; by: string; at: string } | null;
}
