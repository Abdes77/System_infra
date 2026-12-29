// The groups of cases. A new group is added here and in `test/make-fixtures.ts`.
import type { Case, Group, WrittenCase } from './case.ts';
import * as csv from './csv.ts';
import * as heavy from './heavy.ts';
import * as json from './json.ts';
import * as kind from './kind.ts';
import * as limits from './limits.ts';
import * as vcard from './vcard.ts';
import * as xlsx from './xlsx.ts';
import * as zip from './zip.ts';

export const GROUPS = { kind, csv, xlsx, vcard, json, zip, limits, heavy } satisfies Record<
  string,
  Group
>;

export type GroupName = keyof typeof GROUPS;
export type Side = 'fixed' | 'hostile';
export const SIDES: Side[] = ['fixed', 'hostile'];
export const groupNames = Object.keys(GROUPS) as GroupName[];

export const groupOf = (name: GroupName): Group => GROUPS[name];
export const casesOf = (name: GroupName, side: Side): (Case | WrittenCase)[] => groupOf(name)[side];
