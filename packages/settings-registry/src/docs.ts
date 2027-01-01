// Markdown documentation of every declared setting (design part 37, section 10; autobuild/SPEC.md
// Q37.120). Ported from the owner's repository (THIRD_PARTY.md), adapted: the source's catalogue
// of categories became modules of a registry, labels come through a catalog lookup, and the
// fixed prose about scopes, placeholders and the store is not ported (it described that product).
// Pure and deterministic: the same registry and labels give the same text.
import type { BoundModule } from './bound.ts';
import type { SettingDeclaration, SettingsRegistry } from './define.ts';
import { describeField } from './fields.ts';

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

function code(text: string): string {
  // A value with backticks needs a fence longer than its longest run of them (CommonMark).
  if (!text.includes('`')) return `\`${text}\``;
  const longest = Math.max(...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence} ${text} ${fence}`;
}

function compareKeys(a: SettingDeclaration, b: SettingDeclaration): number {
  if (a.key === b.key) return 0;
  return a.key < b.key ? -1 : 1;
}

function row(declaration: SettingDeclaration, label: string): string {
  return `| ${[
    code(declaration.key),
    cell(label),
    cell(describeField(declaration.field)),
    cell(code(JSON.stringify(declaration.default))),
    cell(declaration.scopes.join(', ')),
    declaration.tenantEditable ? 'yes' : 'no',
  ].join(' | ')} |`;
}

const INTRO = [
  '# Settings',
  '',
  'GENERATED from the declared settings by `pnpm settings:docs`. Do not edit by hand: change the',
  'declaration and run the command.',
  '',
  'A value is resolved per setting through three layers, the later one winning: the default in',
  "code, the staff preset the tenant is assigned, the tenant's own value. The Layers column says",
  'where a value may be stored; a stored value that is not valid is skipped and the layer below',
  'applies.',
].join('\n');

const KEPT_INTRO = [
  '## Kept by the module itself',
  '',
  'The values of these modules live in a table of the module. They are read and written with the two',
  'procedures named here, whose feature and grant decide who may. No staff preset holds one, and the',
  "server's settings reader refuses these modules: their own code reads them.",
].join('\n');

/** The table of one module: a row per setting, sorted by key. */
function table(
  settings: readonly SettingDeclaration[],
  label: (catalogKey: string) => string | undefined,
): string[] {
  const lines = [
    '| Key | Label | Accepts | Default | Layers | Tenant-editable |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const declaration of [...settings].sort(compareKeys)) {
    const text = label(declaration.labelKey);
    if (text === undefined) {
      throw new Error(
        `No English text for the catalog key "${declaration.labelKey}" (setting ${declaration.module}.${declaration.key}).`,
      );
    }
    lines.push(row(declaration, text));
  }
  return lines;
}

/**
 * Markdown of every setting of the registry: a heading per module (sorted by name), a table row
 * per setting (sorted by key) with its key, English label, what it accepts, default (JSON),
 * layers and whether the tenant may edit it. Below them, when there are any, the modules of
 * `bound` that are not retired, each with its two procedures, its page and the same table.
 * `label` turns a catalog key into English text; when it returns nothing the function throws an
 * Error naming the key.
 */
export function renderSettingsDocs(
  registry: SettingsRegistry,
  label: (catalogKey: string) => string | undefined,
  bound: readonly BoundModule[] = [],
): string {
  const kept = bound
    .filter(({ spec }) => !spec.retired)
    .sort((a, b) => (a.module < b.module ? -1 : 1));
  const lines: string[] = [INTRO, ''];
  const modules = registry.modules();
  if (kept.length === 0 && modules.every((mod) => mod.settings.length === 0)) {
    lines.push('No module declares settings.', '');
  }
  for (const mod of modules) {
    if (mod.settings.length === 0) continue;
    lines.push(`## ${mod.module}`, '', ...table(mod.settings, label), '');
  }
  if (kept.length > 0) lines.push(KEPT_INTRO, '');
  for (const { module, settings, spec } of kept) {
    lines.push(
      `### ${module}`,
      '',
      `Read with ${code(spec.read.procedure)}, written with ${code(spec.write.procedure)}. Page: ${code(spec.page)}.`,
      '',
      ...table(settings, label),
      '',
    );
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
