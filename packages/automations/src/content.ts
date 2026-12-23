// Not built: TSI0S03 writes the bodies.
import type { AutomationDef, Content, ContentProblem, PartValue } from './contract.ts';
import { notBuilt } from './not-built.ts';

export function checkContent(
  def: AutomationDef,
  content: unknown,
): { ok: true; content: Content } | { ok: false; problems: ContentProblem[] } {
  return notBuilt('TSI0S03');
}

export function differences(
  a: Content,
  b: Content,
): { part: string; before: PartValue; after: PartValue }[] {
  return notBuilt('TSI0S03');
}
