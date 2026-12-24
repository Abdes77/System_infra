// `staff.playbooks.*` (TKNW2S06, autobuild/SPEC.md Q37.23, docs/design/part-37.md M9): staff
// research, compare, edit and publish the playbook of a segment (a trade). The rows are platform
// content of no tenant, written through ../playbooks/store.ts as the admin role, each write in one
// transaction with its `platform.staff_audit` row (the document and what the research is asked are
// redacted from it, `REDACTED_INPUT` of ../audit.ts). `generate` only opens the row: the runner of
// the staff worker (../playbooks/runner.ts) does the research. A tenant reads the published
// version alone, on every turn (`platform_api.knowledge_playbook_published`), so a publication
// reaches it on its next one. The answers carry no brief.
import {
  completenessIssues,
  diffPlaybooks,
  documentRuleIssues,
  type ParsedPlaybook,
  type PlaybookIssue,
  parsePlaybookSchema,
  summarizeDiff,
} from '@erp/knowledge/playbooks';
import { stepsModelReady } from '@erp/server/adapters';
import {
  getPublishedVersion,
  listPlaybookSegments,
  listPlaybookVersions,
  openGeneration,
  PlaybookStoreError,
  type PlaybookVersion,
  type PlaybookVersionRef,
  playbookSources,
  publishDraft,
  saveEdited,
  type WriteOptions,
} from '../playbooks/store.ts';
import { type AdminContext, impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Issue = { path: string; code: string };

const refusal = (errors: unknown, issues: Issue[]): Error =>
  (errors as Raise).VALIDATION?.({ data: { issues } }) as Error;

/** Problems of a document as the API names them: place and code, never the text. */
const problems = (issues: readonly PlaybookIssue[]): Issue[] =>
  issues.map(({ path, code }) => ({ path: path || 'document', code }));

/**
 * Runs a write of the store and turns its refusals into errors of the contract; `about` is the
 * input field of a refusal that concerns the write as a whole.
 */
async function mapped<T>(errors: unknown, about: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (!(error instanceof PlaybookStoreError)) throw error;
    const raise = errors as Raise;
    switch (error.code) {
      case 'playbook_not_found':
        throw raise.NOT_FOUND?.() as Error;
      case 'playbook_generation_running':
        throw raise.CONFLICT?.({ data: { reason: error.code } }) as Error;
      case 'CONFLICT':
        throw raise.CONFLICT?.({ data: {} }) as Error;
      case 'playbook_invalid_document':
        throw refusal(errors, problems(error.issues));
      default:
        throw refusal(errors, [
          { path: error.code === 'playbook_unknown_version' ? 'basedOn' : about, code: error.code },
        ]);
    }
  }
}

/** The audit row of a write, in its transaction: the segment and the version it is about. */
const audited = (context: AdminContext): WriteOptions => ({
  record: (tx, row: PlaybookVersionRef) =>
    context.audit.record(tx, {
      target: `playbook:${row.segment}`,
      detail: { version: row.version },
    }),
});

/** The document of a version against its schema; null for a version that has none yet. */
const parsedOf = (row: PlaybookVersion): ParsedPlaybook | null =>
  row.status === 'generating' || row.status === 'failed' ? null : parsePlaybookSchema(row.document);

function versionEntry(row: PlaybookVersion, published: ParsedPlaybook | null) {
  const parsed = parsedOf(row);
  const comparable = row.status !== 'published' && parsed?.ok && published?.ok;
  const diff = comparable ? diffPlaybooks(published.document, parsed.document) : null;
  return {
    version: row.version,
    status: row.status,
    origin: row.origin,
    errorCode: row.errorCode,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    document: row.document,
    sources: playbookSources(row.sources),
    issues: parsed ? problems(parsed.ok ? documentRuleIssues(parsed.document) : parsed.issues) : [],
    completeness: parsed?.ok ? problems(completenessIssues(parsed.document)) : [],
    diff: diff && { changedSections: [...diff.changedSections], summary: summarizeDiff(diff) },
  };
}

export const playbooksList = impl.staff.playbooks.list.handler(async ({ input }) => {
  if (input.segment === undefined) {
    const segments = await listPlaybookSegments();
    return {
      segments: segments.map(({ published, ...segment }) => ({
        ...segment,
        published: published && {
          version: published.version,
          publishedAt: published.publishedAt.toISOString(),
        },
      })),
    };
  }
  const rows = await listPlaybookVersions(input.segment);
  // The published version may be older than every version of the page.
  const published =
    rows.find((row) => row.status === 'published') ?? (await getPublishedVersion(input.segment));
  const against = published && parsedOf(published);
  return { segment: input.segment, versions: rows.map((row) => versionEntry(row, against)) };
});

export const playbooksGenerate = impl.staff.playbooks.generate.handler(
  async ({ input, context, errors }) => {
    if (!stepsModelReady()) {
      throw refusal(errors, [{ path: 'segment', code: 'playbook_search_unavailable' }]);
    }
    const brief = {
      segment: { slug: input.segment, name: input.name, description: input.description || null },
      regions: input.regions ?? [],
      today: new Date().toISOString().slice(0, 10),
    };
    const row = await mapped(errors, 'segment', () =>
      openGeneration(
        { segment: input.segment, brief, staffId: context.staff.staffId },
        audited(context),
      ),
    );
    return { ...row, status: 'generating' as const };
  },
);

export const playbooksPublish = impl.staff.playbooks.publish.handler(
  async ({ input, context, errors }) => {
    const row = await mapped(errors, 'version', () =>
      publishDraft({ ...input, staffId: context.staff.staffId }, audited(context)),
    );
    return { ...row, status: 'published' as const };
  },
);

export const playbooksEdit = impl.staff.playbooks.edit.handler(
  async ({ input, context, errors }) => {
    const { document, ...row } = await mapped(errors, 'document', () =>
      saveEdited({ ...input, staffId: context.staff.staffId }, audited(context)),
    );
    return {
      ...row,
      status: 'draft' as const,
      completeness: problems(completenessIssues(document)),
    };
  },
);
