// The template store, staff only (docs/contracts/configuration.md §9). Every write runs in one
// transaction on the given erp_admin connection and inserts one `platform.staff_audit` row.
// Stubs with the signatures of the contract until step S032 builds them.
import type { ConfigDoc, ConfigIssue, DraftOp } from '@erp/config';
import type { Actor, SqlRunner } from '@erp/db';

export interface TemplateInfo {
  id: string;
  key: string;
  name: string;
}
export interface TemplateVersionInfo {
  templateId: string;
  version: number;
  status: 'draft' | 'published';
  /** ISO, UTC; null for a draft. */
  publishedAt: string | null;
  publishedBy: string | null;
}
export interface TemplateDraft {
  templateId: string;
  version: number;
  /** The newest published version, or null. */
  baseVersion: number | null;
  open: boolean;
  doc: ConfigDoc;
  issues: ConfigIssue[];
}
export interface CreateTemplateInput {
  /** Defaults to `newId()`. */
  id?: string;
  key: string;
  name: string;
}

const notBuilt = (name: string): Error =>
  new Error(`@erp/server-admin/config: ${name} is not built yet (step S032)`);

/** configuration.md §9.4: the `templates` row, no version. */
export async function createTemplate(
  _conn: SqlRunner,
  _actor: Actor,
  _input: CreateTemplateInput,
): Promise<TemplateInfo> {
  throw notBuilt('createTemplate');
}

/** configuration.md §9.4: the draft row, or what a draft would start with. */
export async function getTemplateDraft(
  _conn: SqlRunner,
  _templateId: string,
): Promise<TemplateDraft> {
  throw notBuilt('getTemplateDraft');
}

/** configuration.md §9.4: applies draft operations to the template's one draft. */
export async function saveTemplateDraft(
  _conn: SqlRunner,
  _actor: Actor,
  _templateId: string,
  _ops: readonly DraftOp[],
): Promise<TemplateDraft> {
  throw notBuilt('saveTemplateDraft');
}

/** configuration.md §9.4: the draft becomes an immutable published version (R16). */
export async function publishTemplateVersion(
  _conn: SqlRunner,
  _actor: Actor,
  _templateId: string,
): Promise<TemplateVersionInfo> {
  throw notBuilt('publishTemplateVersion');
}

/** configuration.md §9.4: every version, newest first. */
export async function listTemplateVersions(
  _conn: SqlRunner,
  _templateId: string,
): Promise<TemplateVersionInfo[]> {
  throw notBuilt('listTemplateVersions');
}
