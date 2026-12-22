// What runs in an account, in the common form, and finding an object again by its marker (Q41.611,
// with C4 of docs/research/advertising-wire-google.md). The spending guard counts from this, so a
// page that would lose an object is an answer that cannot be read, never a shorter list.
import { readCursor, writeCursor } from './cursor.ts';
import { contains, quoted, select } from './gaql.ts';
import {
  checkMarker,
  digits,
  readAdId,
  readCampaignId,
  readGroupId,
  readKeywordId,
} from './ids.ts';
import { type Found, foundIn } from './objects/rows.ts';
import { fieldsOf, SOURCES, type Stage } from './objects/sources.ts';
import { operation } from './operation.ts';
import { flagAt, type JsonObject, listAt, objectAt, optText, Unreadable } from './read.ts';
import { refusalRequest } from './refuse.ts';
import { BIG_ANSWER_BYTES, search } from './request.ts';
import type { Paged, WireObject, WireObjectKind, WireOperations } from './wire.ts';

const ROWS = 500;
const NOT_REMOVED = `!= ${quoted('REMOVED')}`;

// ---------- pages ----------

/** What is read one after the other, and the condition that keeps to the parent. */
interface Scope {
  stages: readonly Stage[];
  where: readonly string[];
}

function scopeOf(kind: WireObjectKind, parentId: string | null): Scope {
  switch (kind) {
    case 'campaign':
      if (parentId !== null) throw new TypeError('parentId of a campaign is not null');
      return { stages: ['campaign'], where: [] };
    case 'ad_group': {
      if (parentId === null) return { stages: ['ad_group', 'asset_group'], where: [] };
      const { campaign, letter } = readCampaignId(parentId);
      const stage = letter === 'P' ? 'asset_group' : 'ad_group';
      return { stages: [stage], where: [`campaign.id = ${campaign}`] };
    }
    case 'ad': {
      if (parentId === null) return { stages: ['ad', 'asset_group'], where: [] };
      const group = readGroupId(parentId);
      const stage = group.kind === 'asset_group' ? 'asset_group' : 'ad';
      return { stages: [stage], where: [`${group.kind}.id = ${group.id}`] };
    }
    case 'keyword': {
      if (parentId === null) return { stages: ['keyword'], where: [] };
      const group = readGroupId(parentId);
      // An asset group has no keywords: nothing is read.
      if (group.kind === 'asset_group') return { stages: [], where: [] };
      return { stages: ['keyword'], where: [`ad_group.id = ${group.id}`] };
    }
    default:
      throw new TypeError('kind is not a kind of object');
  }
}

/** One request of a list. */
interface Turn {
  stage: Stage;
  /** The last id given, `0` at the start of a stage; for keywords Google's page token. */
  token: string;
}

/** Null when the scope has nothing to read. The cursor is not signed: its id is checked again. */
function turnOf({ stages }: Scope, cursor: string | null): Turn | null {
  if (cursor === null) return stages[0] === undefined ? null : { stage: stages[0], token: '0' };
  const { stage, token } = readCursor(cursor, stages) as Turn;
  if (stage === 'keyword' && token === '') throw new TypeError('cursor holds no page token');
  if (stage !== 'keyword' && token !== '0') digits(token, 'cursor');
  return { stage, token };
}

function nextStage({ stages }: Scope, stage: Stage): string | null {
  const next = stages[stages.indexOf(stage) + 1];
  return next === undefined ? null : writeCursor(next, '0');
}

/** The ids must rise from the cursor on, else a page could come back for ever or leave one out. */
function lastNumber(found: readonly Found[], after: string): string {
  let last = after;
  for (const { number } of found) {
    if (BigInt(number) <= BigInt(last)) throw new Unreadable('results is out of order');
    last = number;
  }
  return last;
}

function idPage(scope: Scope, { stage, token }: Turn, found: readonly Found[]): string | null {
  const last = lastNumber(found, token);
  return found.length >= ROWS ? writeCursor(stage, last) : nextStage(scope, stage);
}

/** The ids of keywords are unique only inside an ad group, so Google's own pages are used. */
function keywordPage(json: JsonObject, sent: string | null): string | null {
  const token = optText(json, 'nextPageToken');
  if (!token) return null;
  if (token === sent) throw new Unreadable('nextPageToken is the one that was sent');
  return writeCursor('keyword', token);
}

// ---------- the operations ----------

export const listObjects: WireOperations['listObjects'] = operation({
  effect: 'read',
  build(ctx, { kind, parentId, cursor }) {
    const scope = scopeOf(kind, parentId);
    const turn = turnOf(scope, cursor);
    if (turn === null) return refusalRequest(ctx);
    const { from, id, status, parentStatus } = SOURCES[turn.stage];
    const where = [
      ...scope.where,
      ...[status, ...parentStatus].map((field) => `${field} ${NOT_REMOVED}`),
    ];
    const fields = fieldsOf(turn.stage);
    if (turn.stage === 'keyword') {
      const query = select({
        fields,
        from,
        where: [...where, 'ad_group_criterion.negative = FALSE'],
      });
      return search(ctx, query, {
        maxResponseBytes: BIG_ANSWER_BYTES,
        ...(cursor === null ? {} : { pageToken: turn.token }),
      });
    }
    where.push(`${id} > ${turn.token}`);
    return search(ctx, select({ fields, from, where, orderBy: id, limit: ROWS }));
  },
  read(ctx, { kind, parentId, cursor }, json) {
    const scope = scopeOf(kind, parentId);
    const turn = turnOf(scope, cursor);
    if (turn === null) return { ok: true, value: { items: [], nextCursor: null } };
    const rows = listAt(json, 'results') as JsonObject[];
    const found = rows.map((row) => foundIn(ctx, turn.stage, kind, row));
    const nextCursor =
      turn.stage === 'keyword'
        ? keywordPage(json, cursor === null ? null : turn.token)
        : idPage(scope, turn, found);
    return { ok: true, value: { items: found.map(({ item }) => item), nextCursor } };
  },
});

/** One object by its numbers alone: the budget and the letter in a campaign's id may be old. */
function oneOf(kind: WireObjectKind, id: string): { stage: Stage; where: string[] } {
  switch (kind) {
    case 'campaign':
      return { stage: 'campaign', where: [`campaign.id = ${readCampaignId(id).campaign}`] };
    case 'ad_group': {
      const group = readGroupId(id);
      return { stage: group.kind, where: [`${group.kind}.id = ${group.id}`] };
    }
    case 'ad': {
      const ad = readAdId(id);
      if (ad.kind === 'asset_group') {
        return { stage: 'asset_group', where: [`asset_group.id = ${ad.id}`] };
      }
      return {
        stage: 'ad',
        where: [`ad_group.id = ${ad.adGroup}`, `ad_group_ad.ad.id = ${ad.ad}`],
      };
    }
    case 'keyword': {
      const { adGroup, criterion } = readKeywordId(id);
      return {
        stage: 'keyword',
        where: [`ad_group.id = ${adGroup}`, `ad_group_criterion.criterion_id = ${criterion}`],
      };
    }
  }
}

function isAsked(kind: WireObjectKind, id: string, { item }: Found): boolean {
  if (kind !== 'campaign') return item.id === id;
  return readCampaignId(item.id).campaign === readCampaignId(id).campaign;
}

export const getObject: WireOperations['getObject'] = operation({
  effect: 'read',
  check(_ctx, { kind, parentId }) {
    scopeOf(kind, parentId);
  },
  build(ctx, { kind, id }) {
    const { stage, where } = oneOf(kind, id);
    const { from } = SOURCES[stage];
    return search(ctx, select({ fields: fieldsOf(stage, true), from, where, limit: 1 }));
  },
  read(ctx, { kind, id }, json) {
    const { stage } = oneOf(kind, id);
    const [row] = listAt(json, 'results') as JsonObject[];
    if (row === undefined) return { ok: true, value: null };
    const found = foundIn(ctx, stage, kind, row);
    if (!isAsked(kind, id, found)) throw new Unreadable('results is of another object');
    // An excluded word is no keyword: the list leaves it out too.
    if (stage === 'keyword' && flagAt(objectAt(row, 'adGroupCriterion'), 'negative')) {
      return { ok: true, value: null };
    }
    return { ok: true, value: found.item };
  },
});

/**
 * An ad's marker stands in the suffix of its address, not in a name. That holds for an asset group
 * asked for as an ad too: its name holds only the marker of the group.
 */
function markerCondition(kind: WireObjectKind, stage: Stage, marker: string): string {
  if (kind !== 'ad') return `${stage}.name LIKE ${contains(`[${marker}]`)}`;
  const field = stage === 'ad' ? 'ad_group_ad.ad.final_url_suffix' : 'asset_group.final_url_suffix';
  return `${field} LIKE ${contains(marker)}`;
}

/** `LIKE` takes upper and lower case for the same, a marker does not. */
function holdsMarker(kind: WireObjectKind, marker: string, { item, suffix }: Found): boolean {
  return kind === 'ad' ? !!suffix?.includes(marker) : item.name.includes(`[${marker}]`);
}

/** Gives removed objects too, as `removed`, so that nobody makes one a second time. */
export const findByMarker: WireOperations['findByMarker'] = operation({
  effect: 'read',
  check(_ctx, { kind, marker }) {
    if (!['campaign', 'ad_group', 'ad'].includes(kind)) {
      throw new TypeError('kind is not one that has a marker');
    }
    checkMarker(marker);
  },
  build(ctx, { kind, parentId, marker, cursor }) {
    const scope = scopeOf(kind, parentId);
    const { stage, token } = turnOf(scope, cursor) as Turn;
    const { from, id } = SOURCES[stage];
    const where = [...scope.where, markerCondition(kind, stage, marker), `${id} > ${token}`];
    const fields = fieldsOf(stage, true);
    return search(ctx, select({ fields, from, where, orderBy: id, limit: ROWS }));
  },
  read(ctx, { kind, parentId, marker, cursor }, json) {
    const scope = scopeOf(kind, parentId);
    const turn = turnOf(scope, cursor) as Turn;
    const rows = listAt(json, 'results') as JsonObject[];
    const found = rows.map((row) => foundIn(ctx, turn.stage, kind, row));
    const ours = found.filter((one) => holdsMarker(kind, marker, one));
    const value: Paged<WireObject> = {
      items: ours.map(({ item }) => item),
      nextCursor: idPage(scope, turn, found),
    };
    return { ok: true, value };
  },
});
