// Every profile this template brings for the import, in the shape `setTemplateProfiles` of
// `@erp/server/intake/template-profiles` takes: `files` for the exports of known systems, `connected`
// for platforms read through their connection, by the key of the source. The entry of each process
// that runs the jobs hands them over, so what is not named here is known to nobody.
import template from '../template.json' with { type: 'json' };
import googleContactsConnected from './connected/google_contacts.json' with { type: 'json' };
import jobberConnected from './connected/jobber.json' with { type: 'json' };
import microsoftContactsConnected from './connected/microsoft_contacts.json' with { type: 'json' };
import pipedriveConnected from './connected/pipedrive.json' with { type: 'json' };
import googleContacts from './profiles/google-contacts.json' with { type: 'json' };
import hubspot from './profiles/hubspot.json' with { type: 'json' };
import jobber from './profiles/jobber.json' with { type: 'json' };
import outlookContacts from './profiles/outlook-contacts.json' with { type: 'json' };
import pipedrive from './profiles/pipedrive.json' with { type: 'json' };
import salesforce from './profiles/salesforce.json' with { type: 'json' };
import vcard from './profiles/vcard.json' with { type: 'json' };
import zohoCrm from './profiles/zoho-crm.json' with { type: 'json' };

interface Profiles {
  files: readonly unknown[];
  connected: Readonly<Record<string, unknown>>;
}

const profiles: Profiles = {
  files: [googleContacts, hubspot, jobber, outlookContacts, pipedrive, salesforce, vcard, zohoCrm],
  connected: {
    google_contacts: googleContactsConnected,
    jobber: jobberConnected,
    microsoft_contacts: microsoftContactsConnected,
    pipedrive: pipedriveConnected,
  },
};

/** By the id of the template. */
export const PROFILES: Readonly<Record<string, Profiles>> = { [template.id]: profiles };
