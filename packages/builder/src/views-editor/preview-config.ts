// What the live preview of a view is made of (QU05.61, .62): the configuration of a small app with
// one page that lists the view, a client that can only read, and the words of a refusal. No React.
import type { BlockDataError } from '@erp/blocks';
import { type ResolvedConfig, type ResolvedView, viewFieldRefs } from '@erp/config';
import { SYSTEM_FIELDS } from '@erp/records/model';
import type { RuntimeApi } from '@erp/runtime';
import type { PreviewApi } from '../preview/Preview.tsx';
import type { ViewObject } from './model.ts';

/** How many records the preview shows. */
export const PREVIEW_ROWS = 10;

/** What the page is made with: ids of its own, and the version of the list block. */
export interface PreviewIds {
  page: string;
  node: string;
  listVersion: number;
}

/** The view as the configuration of a user holds it: its body without `roles`. */
export function resolvedView({ id, key, body }: ViewObject): ResolvedView {
  const { roles: _roles, ...rest } = body;
  return { id, key, ...rest };
}

/**
 * The configuration of the preview: this view alone, on one page that is the home page, in which
 * nothing can be made or changed. `type`: the person's configuration does not have the record
 * type. `field`: the view names a field it does not have, or one only the draft has. The runtime
 * asks the server as if such a field were empty, so its rows would ignore that part of the view.
 */
export function previewConfig(
  config: ResolvedConfig,
  view: ViewObject,
  ids: PreviewIds,
): ResolvedConfig | { problem: 'type' | 'field' } {
  const type = config.recordTypes.find((t) => t.id === view.body.typeId);
  if (!type) return { problem: 'type' };
  const known = new Set(type.fields.filter((f) => !f.unpublished).map((f) => f.id));
  const named = viewFieldRefs(view.body).map((ref) => ref.field);
  if (named.some((field) => !Object.hasOwn(SYSTEM_FIELDS, field) && !known.has(field))) {
    return { problem: 'field' };
  }
  const closed = {
    ...type,
    access: { ...type.access, create: { allow: false }, update: { allow: false } } as const,
  };
  return {
    ...config,
    recordTypes: config.recordTypes.map((t) => (t === type ? closed : t)),
    navigation: [],
    homePageId: ids.page,
    views: [resolvedView(view)],
    pages: [
      {
        id: ids.page,
        key: 'view_preview',
        title: view.body.name,
        params: [],
        vars: [],
        root: {
          id: ids.node,
          type: 'list',
          v: ids.listVersion,
          settings: {
            typeId: type.id,
            viewId: view.id,
            columns: [],
            pageSize: PREVIEW_ROWS,
            userFilter: false,
          },
        },
      },
    ],
  };
}

/** The features whose tools the preview does not show: the files of a list. */
const NOT_SHOWN: ReadonlySet<string> = new Set(['records.csv']);

const refuse = async (): Promise<never> => {
  throw new Error('the preview of a view only reads');
};

/**
 * The preview client with its reads alone. Every write is refused here and never sent; a
 * procedure that is not named here is not there. The client of an app is an oRPC proxy, which has
 * every name, so nothing is copied from it.
 */
export function readingApi(api: PreviewApi): RuntimeApi {
  const { records, people, org, formulas, money } = api;
  const rates = money?.rates;
  return {
    me: {
      get: async (...args) => {
        const me = await api.me.get(...args);
        return { ...me, features: me.features.filter((f) => !NOT_SHOWN.has(f)) };
      },
    },
    records: {
      list: (...args) => records.list(...args),
      get: (...args) => records.get(...args),
      totals: (...args) => records.totals(...args),
      labels: (...args) => records.labels(...args),
      computed: (...args) => records.computed(...args),
      search: refuse,
      uniqueStatus: refuse,
      uniqueRecheck: refuse,
      exportCsv: refuse,
      importCsv: refuse,
      create: refuse,
      update: refuse,
      remove: refuse,
    },
    ...(people ? { people: { list: (...args) => people.list(...args) } } : {}),
    ...(org ? { org: { unitsList: (...args) => org.unitsList(...args) } } : {}),
    ...(formulas ? { formulas: { plans: (...args) => formulas.plans(...args) } } : {}),
    ...(money
      ? {
          money: {
            context: (...args) => money.context(...args),
            ...(rates ? { rates: { table: (...args) => rates.table(...args) } } : {}),
          },
        }
      : {}),
  };
}

export type Refusal =
  | 'fieldNotReady'
  | 'unknownField'
  | 'filter'
  | 'queryLimit'
  | 'forbidden'
  | 'other';

/** Why the server refused a read of the view: the end of `views:preview.refused.<…>`. */
export function refusalOf(error: Pick<BlockDataError, 'code' | 'issues'> | null): Refusal {
  switch (error?.code) {
    case 'VALIDATION': {
      const codes = error.issues?.map((issue) => issue.code) ?? [];
      // Before "try again": trying again does not help while a field can never be used.
      if (codes.includes('unknown_field')) return 'unknownField';
      return codes.includes('field_not_ready') ? 'fieldNotReady' : 'filter';
    }
    case 'QUERY_LIMIT':
      return 'queryLimit';
    case 'FORBIDDEN':
      return 'forbidden';
    default:
      return 'other';
  }
}
