// What the SCIM server says of itself (docs/design/part-12.md 2.21; RFC 7643 sections 5 to 7; step
// T12ES12a): `ServiceProviderConfig`, `ResourceTypes` and `Schemas`. They name only what the server
// does (./users.ts, ./groups.ts). `base` is the address of the SCIM server on the host the request
// came on.
import { MAX_PAGE } from './list.ts';
import { GROUP_SCHEMA, USER_SCHEMA } from './patch.ts';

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

const resourceType = (base: string, id: string, description: string, schema: string) => ({
  schemas: [RESOURCE_TYPE_SCHEMA],
  id,
  name: id,
  endpoint: `/${id}s`,
  description,
  schema,
  schemaExtensions: [],
  meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/${id}` },
});

export const resourceTypes = (base: string) => [
  resourceType(base, 'User', 'A person the directory gives access to the workspace', USER_SCHEMA),
  resourceType(base, 'Group', 'A group of the directory', GROUP_SCHEMA),
];

interface Attribute {
  name: string;
  type: 'string' | 'boolean' | 'complex' | 'reference';
  description: string;
  multiValued?: boolean;
  required?: boolean;
  mutability?: 'readWrite' | 'readOnly';
  uniqueness?: 'none' | 'server';
  referenceTypes?: string[];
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

const GROUP_ATTRIBUTES = [
  attribute({
    name: 'displayName',
    type: 'string',
    description: 'The name of the group',
    required: true,
  }),
  attribute({
    name: 'members',
    type: 'complex',
    description: 'The users in the group, never another group',
    multiValued: true,
    subAttributes: [
      attribute({ name: 'value', type: 'string', description: 'The id of the user' }),
      attribute({
        name: '$ref',
        type: 'reference',
        description: 'The address of the user',
        mutability: 'readOnly',
        referenceTypes: ['User'],
      }),
      attribute({
        name: 'display',
        type: 'string',
        description: 'The name of the user',
        mutability: 'readOnly',
      }),
      attribute({
        name: 'type',
        type: 'string',
        description: 'Always User',
        mutability: 'readOnly',
      }),
    ],
  }),
];

const schema = (
  base: string,
  id: string,
  name: string,
  description: string,
  attributes: object[],
) => ({
  schemas: [SCHEMA_SCHEMA],
  id,
  name,
  description,
  attributes,
  meta: { resourceType: 'Schema', location: `${base}/Schemas/${id}` },
});

export const schemas = (base: string) => [
  schema(base, USER_SCHEMA, 'User', 'User account', USER_ATTRIBUTES),
  schema(base, GROUP_SCHEMA, 'Group', 'Group', GROUP_ATTRIBUTES),
];
