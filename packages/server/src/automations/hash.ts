// The hashes by which versions are told apart: the same parts give the same hash, whatever their
// order.
import type { Content } from '@erp/automations';
import { canonicalJson } from '@erp/workflow';
import { sha256Hex } from '../hash.ts';

/** The hash of a content (`platform.automation_versions.sha256`). */
export function contentSha256(content: Content): string {
  return sha256Hex(canonicalJson(content));
}

/**
 * The hash of a base as the tick sees it (`platform.automations.base_seen`): format and content
 * together, so the same texts under a new format are another base.
 */
export function baseSha256(base: { format: number; content: Content }): string {
  return sha256Hex(canonicalJson({ format: base.format, content: base.content }));
}
