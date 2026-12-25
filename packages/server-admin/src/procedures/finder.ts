// `finder.*` (docs/design/part-39.md section 9.7, "Staff"; track TLFC): the releases of the place
// catalogue and the platform's record of the changes that hold for every tenant. The rules are those
// of `../finder`; here the input is checked before the database is asked, and each refusal becomes an
// error of the contract. A change and its `platform.staff_audit` row commit together or not at all.
//
// `changes.undo` passes the gate with `advertising.read`; who may undo is decided by the kind of the
// change (`FINDER_CHANGE_KINDS`), read from its row before anything is asked of the store.
import type { FinderCatalogueRelease } from '@erp/api-contract-admin';
import { authDb } from '@erp/db';
import { isPlaceId } from '@erp/server/finder/catalogue';
import {
  activateCatalogue,
  addRemoval,
  CatalogueChangedError,
  CatalogueFilesError,
  checkCatalogueFiles,
  contentOf,
  FinderCursorError,
  finderChangeKind,
  isPlaceInUse,
  listFinderChanges,
  listRemovals,
  type PlacePosition,
  RemovalCannotJoinError,
  RemovalExistsError,
  undoFinderChange,
} from '../finder/index.ts';
import { impl } from './base.ts';

type Issue = { path: string; code: string };
type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The names `platform.finder_catalogues` and `platform.finder_changes` take (3900, 3901). */
const RELEASE = /^20\d\d-\d\d-\d\d\.\d{1,3}$/;
const KIND = /^[a-z][a-z_]{1,39}$/;

const MAX_RELEASES = 60;
const CHANGES_PAGE = 50;
const REMOVALS_PAGE = 50;
const MIN_REASON = 3;
const MAX_REASON = 500;

const refuse = (errors: unknown, issues: Issue[]): void => {
  if (issues.length > 0) throw (errors as Raise).VALIDATION?.({ data: { issues } }) as Error;
};
const notFound = (errors: unknown): Error => (errors as Raise).NOT_FOUND?.() as Error;
const conflict = (errors: unknown, reason: string): Error =>
  (errors as Raise).CONFLICT?.({ data: { reason } }) as Error;

/** The issues of a trimmed reason; its characters are counted as the database counts them. */
function reasonIssues(reason: string): Issue[] {
  if (reason === '') return [{ path: 'reason', code: 'required' }];
  const { length } = [...reason];
  if (length < MIN_REASON) return [{ path: 'reason', code: 'too_short' }];
  return length > MAX_REASON ? [{ path: 'reason', code: 'too_long' }] : [];
}

// ---- the catalogue ----

interface ReleaseRow extends Record<string, unknown> {
  release: string;
  source: string;
  state: FinderCatalogueRelease['state'];
  places: string | number | null;
  countries: Record<string, unknown>;
  imported_at: Date | null;
  activated_at: Date | null;
  files_removed: boolean;
}

const figure = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) ? value : null;

/** What the import noted per country, without the names and hashes of files. */
const countriesOf = (countries: Record<string, unknown>): FinderCatalogueRelease['countries'] =>
  Object.keys(countries)
    .sort()
    .map((country) => {
      const noted = (countries[country] ?? {}) as Record<string, unknown>;
      return {
        country,
        places: figure(noted.places),
        withSite: figure(noted.withSite),
        withPhone: figure(noted.withPhone),
        packedBytes: figure(noted.packedBytes),
      };
    });

export const finderCatalogueList = impl.finder.catalogue.list.handler(async () => {
  // Newest first by the day, then by the number after the dot: `.10` comes after `.9`.
  const rows = await authDb('admin').query<ReleaseRow>(
    `select release, source, state, places, countries, imported_at, activated_at,
            cleaned_at is not null as files_removed
       from platform.finder_catalogues
      order by split_part(release, '.', 1) collate "C" desc,
               split_part(release, '.', 2)::int desc
      limit $1::int`,
    [MAX_RELEASES],
  );
  return {
    releases: rows.map((r) => ({
      release: r.release,
      source: r.source,
      state: r.state,
      content: contentOf(r.release, r.countries),
      places: r.places === null ? null : Number(r.places),
      countries: countriesOf(r.countries),
      importedAt: r.imported_at?.toISOString() ?? null,
      // A release that was cleaned and imported anew keeps the time of its earlier use in the table.
      activatedAt:
        r.state === 'active' || r.state === 'old' ? (r.activated_at?.toISOString() ?? null) : null,
      filesRemoved: r.files_removed,
    })),
  };
});

/** The code `platform_api.finder_catalogue_activate` refused with; null for any other error. */
function refusalOf(error: unknown): string | null {
  const e = error as { code?: unknown; message?: unknown } | null;
  return e?.code === 'P0001' && typeof e.message === 'string' ? e.message : null;
}

export const finderCatalogueActivate = impl.finder.catalogue.activate.handler(
  async ({ input, errors, context }) => {
    const { release, content } = input;
    const reason = input.reason.trim();
    refuse(errors, [
      ...(RELEASE.test(release) ? [] : [{ path: 'release', code: 'invalid_release' }]),
      ...reasonIssues(reason),
    ]);
    try {
      const checked = await checkCatalogueFiles(release);
      return await authDb('admin').transaction(async (tx) => {
        const { previous } = await activateCatalogue(
          tx,
          { release, content, reason, by: context.staff.staffId },
          checked,
        );
        await context.audit.record(tx, { target: 'finder:catalogue', detail: { previous } });
        return { release, previous };
      });
    } catch (error) {
      if (error instanceof CatalogueFilesError)
        refuse(errors, [{ path: 'release', code: 'files_changed' }]);
      if (error instanceof CatalogueChangedError) throw conflict(errors, 'changed_since');
      switch (refusalOf(error)) {
        case 'CATALOGUE_NOT_FOUND':
          throw notFound(errors);
        case 'CATALOGUE_NOT_READY':
          refuse(errors, [{ path: 'release', code: 'not_ready' }]);
          break;
        case 'CATALOGUE_CHANGED':
          throw conflict(errors, 'changed_since');
      }
      throw error;
    }
  },
);

// ---- businesses taken out ----

const lengthOf = (text: string): number => [...text].length;
/** The bounds of `platform.finder_removals` (3902). */
const MAX_LENGTH = { source: 100, recordId: 500 } as const;

/** An id of another form is in no release: it would be stored and hide nothing. */
const placeIdIssues = (value: string | null): Issue[] =>
  value === null || isPlaceId(value) ? [] : [{ path: 'placeId', code: 'invalid_id' }];

/**
 * An id has no space in it, so that a name or an address typed here by mistake is refused and not
 * stored; a dataset may have one. Control characters and characters nobody sees (Cf: a zero width
 * space that was copied along) are in none: such an id would be stored and hide nothing.
 */
function idIssues(path: keyof typeof MAX_LENGTH, value: string | null): Issue[] {
  if (value === null) return [];
  if (lengthOf(value) > MAX_LENGTH[path]) return [{ path, code: 'too_long' }];
  // A lone half of a character (Cs) could not be stored as it is.
  const wrong = path === 'source' ? /[\p{Cc}\p{Cf}\p{Cs}]/u : /[\s\p{Cc}\p{Cf}\p{Cs}]/u;
  return wrong.test(value) ? [{ path, code: 'invalid_id' }] : [];
}

/** The country becomes part of a key, and a square is found by the two others. */
function positionIssues(position: PlacePosition | undefined): Issue[] {
  if (!position) return [];
  const { country, latitude, longitude } = position;
  const right =
    /^[A-Z]{2}$/.test(country) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  return right ? [] : [{ path: 'position', code: 'invalid_position' }];
}

export const finderRemovalsList = impl.finder.removals.list.handler(async ({ input, errors }) => {
  try {
    return await listRemovals({ cursor: input.cursor ?? null, limit: REMOVALS_PAGE });
  } catch (error) {
    if (error instanceof FinderCursorError) {
      refuse(errors, [{ path: 'cursor', code: 'invalid_cursor' }]);
    }
    throw error;
  }
});

export const finderRemovalsAdd = impl.finder.removals.add.handler(
  async ({ input, errors, context }) => {
    const given = (value: string | undefined): string | null => value?.trim() || null;
    const place = {
      placeId: given(input.placeId),
      source: given(input.source),
      recordId: given(input.recordId),
    };
    const reason = input.reason.trim();
    const { placeId, source, recordId } = place;
    refuse(errors, [
      ...(placeId === null && source === null && recordId === null
        ? [{ path: 'placeId', code: 'required' }]
        : []),
      ...(source === null && recordId !== null ? [{ path: 'source', code: 'required' }] : []),
      ...(source !== null && recordId === null ? [{ path: 'recordId', code: 'required' }] : []),
      ...placeIdIssues(placeId),
      ...idIssues('source', source),
      ...idIssues('recordId', recordId),
      ...positionIssues(input.position),
      ...reasonIssues(reason),
    ]);
    let added: { id: string; change: string };
    try {
      added = await authDb('admin').transaction(async (tx) => {
        const done = await addRemoval(tx, { ...place, reason, by: context.staff.staffId });
        await context.audit.record(tx, { target: `finder:removal:${done.id}` });
        return done;
      });
    } catch (error) {
      if (error instanceof RemovalExistsError) throw conflict(errors, 'already_removed');
      if (error instanceof RemovalCannotJoinError) throw conflict(errors, 'cannot_join');
      throw error;
    }
    // After the commit: the place is hidden whatever the file store says, or does not say.
    const inUse =
      placeId === null || !input.position ? null : await isPlaceInUse(placeId, input.position);
    return { ...added, inUse };
  },
);

// ---- the changes ----

export const finderChangesList = impl.finder.changes.list.handler(
  async ({ input, errors, context }) => {
    const { kind, cursor } = input;
    refuse(
      errors,
      kind === undefined || KIND.test(kind) ? [] : [{ path: 'kind', code: 'invalid_kind' }],
    );
    try {
      const page = await listFinderChanges({
        ...(kind === undefined ? {} : { kind }),
        cursor: cursor ?? null,
        limit: CHANGES_PAGE,
      });
      return {
        changes: page.changes.map((change) => {
          const needs = finderChangeKind(change.kind)?.permission;
          return {
            ...change,
            canUndo: !change.undone && needs !== undefined && context.permissions.includes(needs),
          };
        }),
        next: page.next,
      };
    } catch (error) {
      // The cursor is read before the changes are: nothing was looked up.
      if (error instanceof FinderCursorError) {
        refuse(errors, [{ path: 'cursor', code: 'invalid_cursor' }]);
      }
      throw error;
    }
  },
);

export const finderChangesUndo = impl.finder.changes.undo.handler(
  async ({ input, errors, context }) => {
    const reason = input.reason.trim();
    refuse(errors, [
      ...(UUID.test(input.id) ? [] : [{ path: 'id', code: 'invalid_id' }]),
      ...reasonIssues(reason),
    ]);
    // As the database writes it, so that every audit row of one change has one target.
    const id = input.id.toLowerCase();
    const answer = await undoFinderChange(id, {
      by: context.staff.staffId,
      reason,
      permissions: context.permissions,
      recorded: (tx) => context.audit.record(tx, { target: `finder:change:${id}` }),
    });
    if (answer.ok) return { id: answer.id };
    switch (answer.because) {
      case 'not_found':
        throw notFound(errors);
      case 'forbidden':
        throw (errors as Raise).FORBIDDEN?.() as Error;
      default:
        throw conflict(errors, answer.because);
    }
  },
);
