// What the templates say about their record types (docs/design/part-40-settings.md P9), by the id of
// the template. The server knows no template: the entry of the app that runs it hands the parsed files
// over when it loads (`apps/client/server/index.ts`). Without them the matching works by names alone.
import type { Pin } from '@erp/config';
import { parseTemplateHints, type TemplateHints } from '../intake-setup/index.ts';

let registered: ReadonlyMap<string, TemplateHints> = new Map();

/**
 * Registers the hints: template id -> the parsed `intake/setup.json`, in place of all that were there.
 * A broken entry is left out with one log line; the server starts all the same.
 */
export function setTemplateSetup(byTemplate: Readonly<Record<string, unknown>>): void {
  const hints = new Map<string, TemplateHints>();
  for (const [templateId, data] of Object.entries(byTemplate)) {
    const read = parseTemplateHints(data);
    if (read.ok) hints.set(templateId, read.hints);
    else console.error('intake.template_setup_invalid', { templateId });
  }
  registered = hints;
}

/** The hints of all pinned templates; of a record type that two of them name, those of the first pin. */
export function templateHintsOf(pins: readonly Pin[]): TemplateHints {
  const types = new Map<string, TemplateHints['types'][string]>();
  for (const { templateId } of pins) {
    for (const [key, hints] of Object.entries(registered.get(templateId)?.types ?? {})) {
      if (!types.has(key)) types.set(key, hints);
    }
  }
  return { types: Object.fromEntries(types) };
}
