// The menu of the frame is a `<details>`, which opens and closes by itself. This only closes it
// when the visitor is done with it: never opens it, and changes nothing before an event.

export function menu(element: HTMLElement): void {
  const details = element as HTMLDetailsElement;
  const page = details.ownerDocument;
  const close = () => {
    details.open = false;
  };

  page.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !details.open) return;
    close();
    details.querySelector('summary')?.focus();
  });

  // A phone sends no `click` to the document for a tap on plain text, but always `pointerup`.
  const outside = (event: Event) => {
    if (!details.contains(event.target as Node)) close();
  };
  page.addEventListener('click', outside);
  page.addEventListener('pointerup', outside);

  // Without `relatedTarget` nothing else got the focus: a tap, or the window was left.
  details.addEventListener('focusout', (event) => {
    const next = event.relatedTarget as Node | null;
    if (next !== null && !details.contains(next)) close();
  });

  details.addEventListener('click', (event) => {
    const link = (event.target as Element).closest('a[href]') as HTMLAnchorElement | null;
    if (link === null) return;
    const [to, hash] = link.href.split('#');
    if (hash !== undefined && to === page.location.href.split('#')[0]) close();
  });
}
