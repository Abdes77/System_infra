// The product's row (`RevenueRowInput`) and the row of the stories (`RevenueRow`) are one shape:
// each is assignable to the other and they name the same fields. Checked by
// `node autobuild/archive/TAB2/steps/tab2-checks.mjs types`; there is nothing to run.
import type { RevenueRowInput } from '@erp/db';
import type { RevenueRow } from './revenue-stories/shapes.ts';

type Within<A, B> = [A] extends [B] ? true : false;

export const productRowIsStoryRow: Within<RevenueRowInput, RevenueRow> = true;
export const storyRowIsProductRow: Within<RevenueRow, RevenueRowInput> = true;
export const noFieldMoreInProduct: Within<keyof RevenueRowInput, keyof RevenueRow> = true;
export const noFieldMoreInStory: Within<keyof RevenueRow, keyof RevenueRowInput> = true;
