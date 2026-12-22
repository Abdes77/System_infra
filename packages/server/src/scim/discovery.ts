// What the SCIM server says of itself (docs/design/part-12.md 2.21; RFC 7643 sections 5 to 7; step
// T12ES12a): `ServiceProviderConfig`, `ResourceTypes` and `Schemas`. They name only what the server
// does; the type and schema of `Groups` (./groups.ts) are still to be added to the two lists
// (docs/DECISIONS.md, T12ES13). `base` is the address of the SCIM server on the host the request came
// on.
import { MAX_PAGE } from './list.ts';
import { USER_SCHEMA } from './patch.ts';

const CONFIG_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig';
const RESOURCE_TYPE_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:ResourceType';
const SCHEMA_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:Schema';

export const serviceProviderConfig = (base: string) => ({
  schemas: [CONFIG_SCHEMA],
  patch: { supported: true },
  bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
  filter: { supported: true, maxResults: MAX_PAGE },
  changePassword: { supported: false },
  sort: { supported: false },
  etag: { supported: true },
  authenticationSchemes: [
    {
      type: 'oauthbearertoken',
      name: 'Bearer token',
      description:
        'A token made in the settings of the workspace, sent in the Authorization header',
      specUri: 'https://www.rfc-editor.org/info/rfc6750',
      primary: true,
    },
  ],
  meta: { resourceType: 'ServiceProviderConfig', location: `${base}/ServiceProviderConfig` },
});

export const resourceTypes = (base: string) => [
  {
    schemas: [RESOURCE_TYPE_SCHEMA],
    id: 'User',
    name: 'User',
    endpoint: '/Users',
    description: 'A person the directory gives access to the workspace',
    schema: USER_SCHEMA,
    schemaExtensions: [],
    meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/User` },
  },
];

interface Attribute {
  name: string;
  type: 'string' | 'boolean' | 'complex';
  description: string;
  multiValued?: boolean;
  required?: boolean;
  mutability?: 'readWrite' | 'readOnly';
  uniqueness?: 'none' | 'server';
  subAttributes?: object[];
}

/** An attribute with every characteristic RFC 7643 section 7 asks for. */
const attribute = ({ name, type, description, subAttributes, ...rest }: Attribute): object => ({
  name,
  type,
  multiValued: false,
  description,
  required: false,
  // The text comparisons ignore case, as those of the attributes the RFC defines.
  ...(type === 'string' ? { caseExact: false } : {}),
  mutability: 'readWrite',
  returned: 'default',
  ...(type === 'boolean' ? {} : { uniqueness: 'none' }),
  ...rest,
  ...(subAttributes ? { subAttributes } : {}),
});

const USER_ATTRIBUTES = [
  attribute({
    name: 'userName',
    type: 'string',
    description: 'The email address of the person, in a verified domain of the workspace',
    required: true,
    uniqueness: 'server',
  }),
  attribute({
    name: 'name',
    type: 'complex',
    description: 'The parts of the name',
    subAttributes: [
      attribute({ name: 'givenName', type: 'string', description: 'The given name' }),
      attribute({ name: 'familyName', type: 'string', description: 'The family name' }),
    ],
  }),
  attribute({ name: 'displayName', type: 'string', description: 'The name as it is shown' }),
  attribute({
    name: 'active',
    type: 'boolean',
    description: 'Whether the person may use the workspace',
  }),
  attribute({
    name: 'emails',
    type: 'complex',
    description: 'The address of userName; other addresses are not kept',
    multiValued: true,
    mutability: 'readOnly',
    subAttributes: [
      attribute({
        name: 'value',
        type: 'string',
        description: 'The email address',
        mutability: 'readOnly',
      }),
      attribute({
        name: 'type',
        type: 'string',
        description: 'Always work',
        mutability: 'readOnly',
      }),
      attribute({
        name: 'primary',
        type: 'boolean',
        description: 'Always true',
        mutability: 'readOnly',
      }),
    ],
  }),
];

export const schemas = (base: string) => [
  {
    schemas: [SCHEMA_SCHEMA],
    id: USER_SCHEMA,
    name: 'User',
    description: 'User account',
    attributes: USER_ATTRIBUTES,
    meta: { resourceType: 'Schema', location: `${base}/Schemas/${USER_SCHEMA}` },
  },
];
