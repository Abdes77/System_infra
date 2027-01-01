// What a screen reader needs and no rule without a browser checks for the states the browser does
// not scan (autobuild/archive/TUI08, section 8): names of controls and dialogs, ids used once,
// references that point somewhere, refusals tied to their field, column headers.

const textOf = (el: Element | null | undefined): string => (el?.textContent ?? '').trim();

/** The text of the label around `el`: only a label that is its own, without the control's own text. */
function labelAround(el: Element): string {
  const label = el.closest('label');
  // A label names the control its `for` says, or else the first one in it, and no other.
  if (!label || label.htmlFor || label.querySelector('button, input, select, textarea') !== el) {
    return '';
  }
  const rest = label.cloneNode(true) as Element;
  rest.querySelector('button, input, select, textarea')?.remove();
  return textOf(rest);
}

function nameOf(el: Element, root: ParentNode): string {
  const byId = (el.getAttribute('aria-labelledby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => textOf(root.querySelector(`[id="${id}"]`)))
    .join(' ')
    .trim();
  const label = el.id ? textOf(root.querySelector(`label[for="${el.id}"]`)) : '';
  // A checkbox, switch or radio drawn as a button holds no text: the label around it names it.
  const marked = el.matches('[role="checkbox"], [role="switch"], [role="radio"]');
  const own = el.matches('button, a') && !marked ? textOf(el) : labelAround(el);
  return byId || (el.getAttribute('aria-label') ?? '').trim() || label || own;
}

export function accessProblems(root: ParentNode): string[] {
  const found: string[] = [];
  const all = <T extends Element>(selector: string) => [...root.querySelectorAll<T>(selector)];
  for (const el of all('button, a[href], input, select, textarea, [role$="dialog"]')) {
    if (el.getAttribute('type') === 'hidden' || el.getAttribute('aria-hidden') === 'true') continue;
    if (!nameOf(el, root)) found.push(`no name: ${el.outerHTML.slice(0, 120)}`);
  }
  const ids = all('[id]').map((el) => el.id);
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) {
    found.push(`id used twice: ${id}`);
  }
  for (const el of all('[aria-describedby], [aria-labelledby]')) {
    for (const attribute of ['aria-describedby', 'aria-labelledby']) {
      for (const id of (el.getAttribute(attribute) ?? '').split(' ').filter(Boolean)) {
        if (!ids.includes(id)) found.push(`${attribute} points nowhere: ${id}`);
      }
    }
  }
  for (const el of all('[aria-invalid="true"]')) {
    const told = (el.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .filter(Boolean)
      .some((id) => textOf(root.querySelector(`[id="${id}"]`)) !== '');
    if (!told) found.push(`invalid without a reason: ${el.id}`);
  }
  for (const table of all('table')) {
    if (!table.querySelector('th')) found.push('a table without column headers');
  }
  return found;
}
