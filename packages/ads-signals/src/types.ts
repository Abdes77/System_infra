// The types of the contract (spec Q41.202, design section 14.6). Money is in minor units, a day is
// `YYYY-MM-DD`.
export interface DayPoint {
  day: string;
  spendMinor: number;
  impressions: number;
  clicks: number;
  leads: number;
  customers: number;
  valueMinor: number;
}
export interface Series {
  id: string;
  days: DayPoint[];
}
export interface Totals extends Omit<DayPoint, 'day'> {
  days: number;
}

export interface Rates {
  clickRate: number | null;
  leadRate: number | null;
  customerRate: number | null;
  costPerClick: number | null;
  costPerLead: number | null;
  costPerCustomer: number | null;
  returnOnSpend: number | null;
}

export interface PacingInput {
  limitMinor: number;
  spentMinor: number;
  dayOfMonth: number;
  daysInMonth: number;
  currentDailyMinor: number;
}
export interface Pacing {
  expectedMinor: number;
  ratio: number;
  projectedMinor: number;
  dailyToFinishMinor: number;
  state: 'under' | 'on_course' | 'over';
}

export interface WasteInput {
  spendMinor: number;
  leads: number;
  targetCostMinor: number;
}

export type Metric = 'spend' | 'clicks' | 'leads' | 'costPerClick' | 'clickRate';

export type Verdict =
  | 'insufficient_data'
  | 'a_better'
  | 'b_better'
  | 'no_difference'
  | 'inconclusive';
export interface Trial {
  tries: number;
  hits: number;
}

export interface SplitItem {
  id: string;
  dailyMinor: number;
  minMinor: number;
  maxMinor: number;
  locked: boolean;
  clicks: number;
  leads: number;
  customers: number;
  spendMinor: number;
}
