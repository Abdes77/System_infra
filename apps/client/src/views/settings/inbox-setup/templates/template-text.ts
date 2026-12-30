// The words of a WhatsApp template. `components` is what Meta answered, mirrored as it came: it
// is read defensively and only as text. A shape that is not known gives no text, never an error.

export interface TemplateText {
  header?: string;
  body?: string;
  footer?: string;
  /** The labels of the buttons. */
  buttons: string[];
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const PARTS = { HEADER: 'header', BODY: 'body', FOOTER: 'footer' } as const;

export function templateText(components: unknown): TemplateText {
  const found: TemplateText = { buttons: [] };
  for (const component of list(components)) {
    const { type, text, buttons } = record(component);
    const name = typeof type === 'string' ? type.toUpperCase() : '';
    if (name === 'BUTTONS') {
      for (const button of list(buttons)) {
        const label = record(button).text;
        if (typeof label === 'string' && label !== '') found.buttons.push(label);
      }
    } else if (Object.hasOwn(PARTS, name) && typeof text === 'string' && text !== '') {
      found[PARTS[name as keyof typeof PARTS]] = text;
    }
  }
  return found;
}
