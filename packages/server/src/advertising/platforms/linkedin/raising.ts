// Q41.1508, 2: what each operation of the wire, the seven extras included, can do to the spending.
// The core has the last word on what raises; this list says the same, and a test compares it with the
// wire. The operations of the manager are not here: a binding cannot name them.

export type RaisingWord = 'read' | 'setup' | 'lowers' | 'raises';

const asks = 'It asks and changes nothing.';

export const raising: Readonly<Record<string, { is: RaisingWord; why: string }>> = {
  listAccounts: { is: 'read', why: asks },
  getAccount: { is: 'read', why: asks },
  listIdentities: { is: 'read', why: asks },
  listObjects: { is: 'read', why: asks },
  getObject: { is: 'read', why: asks },
  findByMarker: { is: 'read', why: asks },
  findTargets: { is: 'read', why: asks },
  readFigures: { is: 'read', why: asks },
  listLeadForms: { is: 'read', why: asks },
  listLeads: { is: 'read', why: asks },
  listConversions: { is: 'read', why: asks },
  readState: { is: 'read', why: asks },
  imageState: { is: 'read', why: asks },
  pageNames: { is: 'read', why: asks },

  createCampaign: { is: 'setup', why: 'The group is made as a draft, which cannot spend.' },
  createAdGroup: { is: 'setup', why: 'The LinkedIn campaign is made as a draft: it cannot spend.' },
  createAd: {
    is: 'setup',
    why: 'An ad has no budget of its own: it shares that of its LinkedIn campaign.',
  },
  startImageUpload: { is: 'setup', why: 'It asks for the address of a picture.' },
  uploadImage: { is: 'setup', why: 'A picture shows nowhere until an ad uses it.' },
  createLeadForm: { is: 'setup', why: 'A form costs nothing until an ad shows it.' },
  createConversion: { is: 'setup', why: 'A rule counts results and spends nothing.' },
  tieConversion: { is: 'setup', why: 'It ties a rule that counts; the budget stays as it is.' },
  sendResults: { is: 'setup', why: 'It reports results; the budget stays as it is.' },
  setBid: { is: 'setup', why: 'A bid shares out the daily budget and cannot raise it.' },

  deleteDraft: { is: 'lowers', why: 'What is gone cannot start any more.' },

  setStatus: { is: 'raises', why: 'With `active` it starts what may spend.' },
  setBudget: { is: 'raises', why: 'A higher budget spends more.' },
  setEndDay: { is: 'raises', why: 'A later end spends longer. The binding never sends it.' },
  setRun: {
    is: 'raises',
    why: 'A later end spends longer, and it can start again what ran out, also without `startAgain`.',
  },
  setGroupTotal: {
    is: 'raises',
    why: 'A higher total or a later end can start a group again. Only the live check sends it.',
  },
};
