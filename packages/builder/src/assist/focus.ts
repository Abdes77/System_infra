// What a person may ask the builder's help about. A copy of nothing: the server checks again.
import type { BuilderFocus, Grants } from '@erp/config';

/** The focuses to offer; `any` last, and only with two or more others. Empty: no help at all. */
export function focusesOf(grants: Grants, features: readonly string[]): BuilderFocus[] {
  const focuses: BuilderFocus[] = [];
  if (grants['config.edit.pages']) focuses.push('page');
  if (grants['config.edit.data']) focuses.push('data');
  if (grants['config.edit.workflows'] && features.includes('workflows.core')) {
    focuses.push('workflow');
  }
  if (focuses.length > 1) focuses.push('any');
  return focuses;
}
