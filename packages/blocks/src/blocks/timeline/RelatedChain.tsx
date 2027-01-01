// Reads the related sources of a timeline: one component per visible source, each with one
// `useRecords` and the next one below it (`useRecords` is a hook and takes no empty query), and how
// a feed of the timeline stands.
import { text as pickText, useTranslation } from '@erp/i18n';
import { type ReactNode, useMemo, useState } from 'react';
import { modesOf, useFilling } from '../../fields/index.ts';
import { type BlockDataError, useFormulaPlans, useRecords } from '../../hooks.ts';
import { type Feed, relatedFeed } from './entries.ts';
import { relatedQuery, type VisibleRelated } from './related.ts';

/** Answers that say the user may not read the record now, or that it is gone. */
const UNREADABLE = new Set(['NOT_FOUND', 'FORBIDDEN']);

/** `filling`: its date is a computed field that is still being calculated. */
export type Standing = 'ready' | 'loading' | 'filling' | 'failed' | 'gone';

/**
 * How a feed stands. One that was refused stays so while it is read again (every 30 seconds, or by
 * "Try again"), so that its line neither flickers nor is read out again and again. One whose
 * record may not be read stays so until a read succeeds: another failure after it does not give
 * the record back.
 */
export function useStanding(error: BlockDataError | null, loading: boolean): Standing {
  const [last, setLast] = useState<'failed' | 'gone' | null>(null);
  const gone = error !== null && (UNREADABLE.has(error.code) || last === 'gone');
  const refused = gone ? 'gone' : error ? 'failed' : null;
  const fault = refused ?? (loading ? last : null);
  if (fault !== last) setLast(fault);
  return fault ?? (loading ? 'loading' : 'ready');
}

/** A feed as the list draws it: its loaded entries, how it stands, and its calls. */
export interface Source extends Feed {
  standing: Standing;
  /** What the person reads when it could not be loaded. */
  failedText: string;
  loadMore(): void;
  refetch(): void;
}

interface ChainProps {
  sources: readonly VisibleRelated[];
  recordId: string;
  pageSize: number;
  children: (loaded: readonly Source[]) => ReactNode;
}

type LinkProps = ChainProps & { index: number; loaded: readonly Source[] };

/** Reads the sources one after another down the tree, then renders with all of them. */
export function RelatedChain(props: ChainProps) {
  return <Link {...props} index={0} loaded={[]} />;
}

function Link(props: LinkProps) {
  const source = props.sources[props.index];
  if (!source) return <>{props.children(props.loaded)}</>;
  return <StoredSource key={source.index} {...props} source={source} />;
}

/** A source whose date is known to be computed on read is left out: the server cannot sort by it. */
function StoredSource(props: LinkProps & { source: VisibleRelated }) {
  const modes = modesOf(useFormulaPlans(props.source.type.id));
  if (modes[props.source.date.field.id] === 'read')
    return <Link {...props} index={props.index + 1} />;
  return <SourceRecords {...props} />;
}

function SourceRecords({ source, ...props }: LinkProps & { source: VisibleRelated }) {
  const { t, i18n } = useTranslation('records');
  const query = useMemo(
    () => relatedQuery(source.source, props.recordId, props.pageSize),
    [source.source, props.recordId, props.pageSize],
  );
  const records = useRecords(query);
  const standing = useStanding(records.error, records.status === 'pending');
  const filling = useFilling(records, JSON.stringify(query));
  const failed = records.status === 'error';
  // The rows of a refused read are not the user's to see any more, whether or not the runtime still
  // hands them on (that of `packages/runtime` does not).
  const rows = standing === 'gone' ? [] : records.rows;
  const loaded: Source = {
    // A failed source has no further page to wait for: it would cut off the other feeds.
    ...relatedFeed({ rows, hasMore: !failed && records.hasMore }, source),
    // A related type that may not be read is one failed line: the record itself is still there.
    standing: filling ? 'filling' : standing === 'gone' ? 'failed' : standing,
    failedText: t('timeline.failed.related', {
      type: pickText(source.type.name, i18n.language) || source.type.key,
    }),
    loadMore: records.loadMore,
    refetch: records.refetch,
  };
  return <Link {...props} index={props.index + 1} loaded={[...props.loaded, loaded]} />;
}
