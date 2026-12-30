// The pack's light colours as declarations, as the build gives them to the chat.
import pack from '../../config/src/design/packs/vanyre.json' with { type: 'json' };

export const COLORS = Object.entries(pack.colors.light)
  .filter(([, value]) => value.startsWith('#'))
  .map(([name, value]) => `--${name}:${value}`)
  .join(';');
