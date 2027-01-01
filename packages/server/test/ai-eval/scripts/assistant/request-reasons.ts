// Why each request of KAS11 is no closed sentence of `assistant/permit-forms.ts` and so is asked, read
// by eye (TAS1S12b). The live report names them; no case is reworded to become one.
export const REQUEST_REASONS: Readonly<Record<string, readonly string[]>> = {
  'more than one value or record in one message': [
    'editor-new-lindholm',
    'heath-amount-and-stage',
    'neuer-deal-hafenkante',
    'new-company-norrtorp',
    'new-contact-marta',
    'new-deal-harbour',
    'new-task-headsets',
    'ny-deal-kajplats',
    'ny-task-revisorn',
    'two-deals-one-stage',
    'two-deals-two-stages',
  ],
  'it states the new value and gives no order': [
    'alder-close-date',
    'birch-betrag',
    'birch-description',
    'birch-phone',
    'cedar-website',
    'editor-juniper-size',
    'okafor-email',
    'rename-ember',
  ],
  'a second sentence or part stands beside the order': [
    'alder-stangs',
    'broschyr-till-elif',
    'domain-faellig',
    'dune-verloren',
    'editor-grove-phone',
    'grove-deal-lost',
    'grove-vunnen',
    'heath-expansion-won',
    'iris-amount',
    'iris-telefon',
    'juniper-probability',
    'novak-mail',
    'task-priority',
    'weber-mejl',
    'weber-title',
  ],
  'its words are in no form of the closed table': [
    'deal-company',
    'demo-room-to-nadia',
    'dune-telefon',
    'fjord-upgrade-negotiation',
    'heath-verhandlung',
    'new-note-office',
  ],
};
/** The reason of one request by its id; one without a reason throws. */
export function reasonOf(id: string): string {
  const name = id.replace('assistant.r-', '');
  const found = Object.entries(REQUEST_REASONS).filter(([, names]) => names.includes(name));
  if (found.length !== 1) throw new Error(`${found.length} reasons for ${id}`);
  return found[0]?.[0] as string;
}
