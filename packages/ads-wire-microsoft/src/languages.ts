// BCP 47 tags to the names of Campaign.Languages. Our campaigns are search campaigns only.
import { refuse } from './request.ts';
import languages from './vendor/languages.json' with { type: 'json' };

const BY_TAG = new Map(
  languages.flatMap(({ name, tags, search }) =>
    tags.map((tag) => [tag.toLowerCase(), { name, search }] as const),
  ),
);

/** The most exact tag wins, then what is left of it without its last part: `es-US`, `es`. */
function find(tag: string) {
  if (!/^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i.test(tag)) return undefined;
  const parts = tag.toLowerCase().split('-');
  for (let n = parts.length; n > 0; n -= 1) {
    const language = BY_TAG.get(parts.slice(0, n).join('-'));
    if (language !== undefined) return language;
  }
  return undefined;
}

/** Microsoft's names, each once; `All` for an empty list. */
export function toVendorLanguages(tags: readonly string[], field: string): string[] {
  if (tags.length === 0) return ['All'];
  const names = tags.map((tag) => {
    const language = find(tag);
    if (!language?.search) {
      return refuse('unknown_language', field, 'Microsoft offers no such language for search.');
    }
    return language.name;
  });
  return [...new Set(names)];
}
