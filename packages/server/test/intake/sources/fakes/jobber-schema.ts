// The part of Jobber's GraphQL schema that track TIMPVJ builds on, written by hand, and the checks a
// document has to pass. Test code only: the product sends constant texts and never imports `graphql`.
// Nothing here was checked against Jobber. The comment of each schema line names its row of
// autobuild/archive/TIMPVJ/reports/TIMPVJS01.md: `F<n>` is a row of "Jobber facts"; a name such as `clients` is a row of
// "Fields built", with its origin (2023, note or memory). Where a line says `memory`, the name is ours. The
// names of the types are sent only for the custom values and the variables (`ISO8601DateTime`,
// `EncodedId`, `Int`, `String`); all other type names are never sent.
import {
  buildSchema,
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  GRAPHQL_MAX_INT,
  GraphQLError,
  getNamedType,
  isInterfaceType,
  isObjectType,
  Kind,
  type OperationDefinitionNode,
  parse,
  print,
  type SelectionSetNode,
  TypeInfo,
  validate,
  visit,
  visitWithTypeInfo,
} from 'graphql';

export const JOBBER_SDL = `
  scalar EncodedId # F29
  scalar ISO8601DateTime # F14 (memory)
  type Query { # F1
    clients(first: Int, after: String, filter: ClientFilterAttributes): ClientConnection # F8 F14
    client(id: EncodedId!): Client # F28
    properties(first: Int, after: String): PropertyConnection # F8, properties (2023)
    requests(first: Int, after: String, filter: RequestFilterAttributes): RequestConnection # F8 F14
    quotes(first: Int, after: String, filter: QuoteFilterAttributes): QuoteConnection # F8 F14
    quote(id: EncodedId!): Quote # F28
    jobs(first: Int, after: String, sort: [JobsSortInput!]): JobConnection # F8 F16
    visits(first: Int, after: String): VisitConnection # F8, visits (2023)
    invoices(first: Int, after: String, filter: InvoiceFilterAttributes): InvoiceConnection # F8 F14
    users(first: Int, after: String, filter: UsersFilterAttributes): UserConnection # F8 F13
    customFieldConfigurations(first: Int, after: String, filter: CustomFieldConfigurationFilterInput): CustomFieldConfigurationConnection # F31
    account: Account # account (note)
  } # F1

  input Iso8601DateTimeRangeInput { before: ISO8601DateTime after: ISO8601DateTime eq: ISO8601DateTime } # F14
  input ClientFilterAttributes { updatedAt: Iso8601DateTimeRangeInput } # F14
  input RequestFilterAttributes { updatedAt: Iso8601DateTimeRangeInput } # F14
  input QuoteFilterAttributes { updatedAt: Iso8601DateTimeRangeInput } # F14
  input InvoiceFilterAttributes { updatedAt: Iso8601DateTimeRangeInput } # F14
  enum UserStatusEnum { ACTIVATED DEACTIVATED } # F13
  input UsersFilterAttributes { status: UserStatusEnum! } # F13
  enum JobsSortKey { UPDATED_AT CLIENT_FIRST_NAME CLIENT_PRIMARY_NAME } # F11
  enum SortDirectionEnum { ASCENDING DESCENDING } # F16 (ASCENDING: memory)
  input JobsSortInput { key: JobsSortKey! direction: SortDirectionEnum! } # F16
  enum CustomFieldAppliesTo { ALL_CLIENTS ALL_PROPERTIES ALL_QUOTES ALL_JOBS ALL_INVOICES TEAM } # F31
  enum CustomFieldValueType { TEXT NUMERIC TRUE_FALSE AREA DROPDOWN LINK } # F31
  input CustomFieldConfigurationFilterInput { appliesTo: CustomFieldAppliesTo valueType: CustomFieldValueType } # F31

  type PageInfo { hasNextPage: Boolean! endCursor: String hasPreviousPage: Boolean! startCursor: String } # F8
  type ClientEdge { cursor: String node: Client } # F8
  type ClientConnection { nodes: [Client!] edges: [ClientEdge!] pageInfo: PageInfo totalCount: Int } # F8 (the only one with edges here)
  type PropertyConnection { nodes: [Property!] pageInfo: PageInfo totalCount: Int } # F8
  type RequestConnection { nodes: [Request!] pageInfo: PageInfo totalCount: Int } # F8
  type QuoteConnection { nodes: [Quote!] pageInfo: PageInfo totalCount: Int } # F8
  type JobConnection { nodes: [Job!] pageInfo: PageInfo totalCount: Int } # F8
  type VisitConnection { nodes: [Visit!] pageInfo: PageInfo totalCount: Int } # F8
  type InvoiceConnection { nodes: [Invoice!] pageInfo: PageInfo totalCount: Int } # F8
  type UserConnection { nodes: [User!] pageInfo: PageInfo totalCount: Int } # F8
  type CustomFieldConfigurationConnection { nodes: [CustomFieldConfiguration!] pageInfo: PageInfo totalCount: Int } # F31
  type TagConnection { nodes: [Tag!] pageInfo: PageInfo totalCount: Int } # clients (2023)
  type NoteConnection { nodes: [Note!] pageInfo: PageInfo totalCount: Int } # F34
  type LineItemConnection { nodes: [LineItem!] pageInfo: PageInfo totalCount: Int } # F34

  type Email { address: String description: String primary: Boolean } # clients (2023)
  type Phone { number: String description: String primary: Boolean smsAllowed: Boolean } # clients (2023)
  type Tag { label: String } # clients (2023)
  type Address { street1: String street2: String city: String province: String postalCode: String country: String } # clients, properties (2023)

  type Client { # clients (2023)
    id: EncodedId! # clients (2023)
    isCompany: Boolean isLead: Boolean isArchived: Boolean # clients (2023)
    companyName: String title: String firstName: String lastName: String name: String secondaryName: String # clients (2023)
    emails: [Email!] phones: [Phone!] # clients (2023)
    tags(first: Int, after: String): TagConnection # clients (2023)
    billingAddress: Address balance: Float # clients (2023)
    createdAt: ISO8601DateTime updatedAt: ISO8601DateTime jobberWebUri: String # clients (2023)
    notes(first: Int, after: String): NoteConnection # F34, client_notes (note)
    customFields: [CustomFieldUnion!] # F30, custom values (note)
  } # clients (2023)

  type Property { # properties (2023)
    id: EncodedId! client: Client name: String address: Address isBillingAddress: Boolean # properties (2023)
    customFields: [CustomFieldUnion!] # F30, custom values (note)
  } # properties (2023)

  type Request { # requests (2023)
    id: EncodedId! title: String requestStatus: String source: String # requests (2023), F33 (text: values may be new)
    client: Client property: Property contactName: String companyName: String email: String phone: String # requests (2023)
    createdAt: ISO8601DateTime updatedAt: ISO8601DateTime # requests (2023)
    notes(first: Int, after: String): NoteConnection # F34
  } # requests (2023)

  type QuoteAmounts { subtotal: Float discountAmount: Float taxAmount: Float depositAmount: Float total: Float } # quotes (2023)
  type Discount { rate: Float type: String } # quotes (note), F33
  type LineItem { # quote_lines (2023)
    id: EncodedId! name: String description: String quantity: Float unitPrice: Float totalPrice: Float # quote_lines (2023)
    category: String taxable: Boolean optional: Boolean recommended: Boolean textOnly: Boolean # quote_lines (2023), F33
  } # quote_lines (2023)
  type Quote { # quotes (2023)
    id: EncodedId! quoteNumber: String title: String message: String quoteStatus: String # quotes (2023), F33
    client: Client property: Property request: Request amounts: QuoteAmounts # quotes (2023)
    discount: Discount # quotes (note)
    sentAt: ISO8601DateTime createdAt: ISO8601DateTime updatedAt: ISO8601DateTime # quotes (2023)
    lineItems(first: Int, after: String): LineItemConnection # F34, quote_lines (2023)
    notes(first: Int, after: String): NoteConnection # F34
    customFields: [CustomFieldUnion!] # F30, custom values (note)
  } # quotes (2023)

  type Job { # jobs (2023)
    id: EncodedId! jobNumber: Int title: String instructions: String # jobs (2023)
    jobStatus: String jobType: String billingType: String # jobs (2023), F33
    client: Client property: Property quote: Quote request: Request # jobs (2023)
    startAt: ISO8601DateTime endAt: ISO8601DateTime completedAt: ISO8601DateTime total: Float # jobs (2023)
    createdAt: ISO8601DateTime updatedAt: ISO8601DateTime # jobs (2023)
    lineItems(first: Int, after: String): LineItemConnection # F34
    notes(first: Int, after: String): NoteConnection # F34
    customFields: [CustomFieldUnion!] # F30, custom values (note)
  } # jobs (2023)

  type Visit { # visits (2023), F17 (no updatedAt)
    id: EncodedId! title: String instructions: String startAt: ISO8601DateTime endAt: ISO8601DateTime # visits (2023)
    allDay: Boolean isComplete: Boolean completedAt: ISO8601DateTime visitStatus: String # visits (2023), F33
    job: Job client: Client property: Property createdAt: ISO8601DateTime # visits (2023)
    invoice: Invoice # visits (note)
    assignedUsers(first: Int, after: String): UserConnection # visits (2023; a connection: memory)
    lineItems(first: Int, after: String): LineItemConnection # F34
    notes(first: Int, after: String): NoteConnection # F34
  } # visits (2023)

  type InvoiceAmounts { # invoices (2023)
    subtotal: Float discountAmount: Float taxAmount: Float depositAmount: Float # invoices (2023)
    tipsTotal: Float paymentsTotal: Float invoiceBalance: Float total: Float # invoices (2023)
  } # invoices (2023)
  type Invoice { # invoices (2023)
    id: EncodedId! invoiceNumber: String subject: String message: String invoiceStatus: String # invoices (2023), F33
    issuedDate: ISO8601DateTime dueDate: ISO8601DateTime receivedDate: ISO8601DateTime client: Client # invoices (2023)
    jobs(first: Int, after: String): JobConnection amounts: InvoiceAmounts # invoices (2023)
    createdAt: ISO8601DateTime updatedAt: ISO8601DateTime # invoices (2023)
    lineItems(first: Int, after: String): LineItemConnection # F34
    notes(first: Int, after: String): NoteConnection # F34
    customFields: [CustomFieldUnion!] # F30, custom values (note)
  } # invoices (2023)

  type UserName { first: String last: String full: String } # users (2023)
  type UserEmail { raw: String } # users (2023)
  type UserPhone { raw: String } # users (note)
  type User { # users (2023), F17 (no updatedAt)
    id: EncodedId! name: UserName email: UserEmail status: String # users (2023), F13
    isAccountOwner: Boolean isAccountAdmin: Boolean # users (2023)
    phone: UserPhone # users (note)
  } # users (2023)

  type Note { id: EncodedId! message: String createdAt: ISO8601DateTime } # client_notes (note)
  type Account { id: EncodedId! name: String } # account (note)

  type CustomFieldText { label: String valueText: String } # F30
  type CustomFieldNumeric { label: String valueNumeric: Float unit: String } # F30
  type CustomFieldDropdown { label: String valueDropdown: String } # F30
  type CustomFieldTrueFalse { label: String valueTrueFalse: Boolean } # F30
  type CustomFieldAreaValue { length: Float width: Float } # F30
  type CustomFieldArea { label: String valueArea: CustomFieldAreaValue } # F30
  type CustomFieldLink { label: String } # F30 (its value is not asked for)
  union CustomFieldUnion = CustomFieldText | CustomFieldNumeric | CustomFieldDropdown | CustomFieldTrueFalse | CustomFieldArea | CustomFieldLink # F30
  type CustomFieldConfiguration { id: EncodedId! name: String unit: String dropdownOptions: [String!] } # F31
`;

export const jobberSchema = buildSchema(JOBBER_SDL);

/** The variables a document may name, each with the one type it may declare. */
const VARIABLES = new Map([
  ['first', 'Int!'],
  ['after', 'String'],
  ['since', 'ISO8601DateTime!'],
  ['id', 'EncodedId!'],
]);

const UTC_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|\+00:00)$/;

/** A UTC time that exists: `Date.parse` alone rolls 30 February over into March. */
const isUtcTime = (value: string): boolean => {
  const at = UTC_TIME.test(value) ? Date.parse(value) : Number.NaN;
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 19) === value.slice(0, 19);
};

const isFirst = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= GRAPHQL_MAX_INT;

const rightKind = (name: string, value: unknown): boolean => {
  if (name === 'first') return isFirst(value);
  if (name === 'after') return value === undefined || value === null || typeof value === 'string';
  if (typeof value !== 'string' || value === '') return false;
  return name === 'id' || isUtcTime(value);
};

const isConnection = (typeName: string) => typeName.endsWith('Connection');

/** The `first` of a connection field: a whole number of 1 or more, else undefined. */
const firstOf = (field: FieldNode, variables: Record<string, unknown>): number | undefined => {
  const value = field.arguments?.find((a) => a.name.value === 'first')?.value;
  const given =
    value?.kind === Kind.INT
      ? Number(value.value)
      : value?.kind === Kind.VARIABLE
        ? variables[value.name.value]
        : undefined;
  return isFirst(given) ? given : undefined;
};

/** Null, or why the document is refused. */
export function checkDocument(query: string, variables: Record<string, unknown>): string | null {
  let document: DocumentNode;
  try {
    document = parse(query);
  } catch (error) {
    if (error instanceof GraphQLError) return error.message;
    throw error;
  }
  const operations = document.definitions.filter(
    (d): d is OperationDefinitionNode => d.kind === Kind.OPERATION_DEFINITION,
  );
  const [operation] = operations;
  if (operations.length !== 1 || operation?.operation !== 'query') {
    return 'a document holds exactly one query operation';
  }
  const invalid = validate(jobberSchema, document)[0];
  if (invalid !== undefined) return invalid.message;

  const declared = new Map(
    (operation.variableDefinitions ?? []).map((d) => [d.variable.name.value, print(d.type)]),
  );
  for (const [name, type] of declared) {
    if (VARIABLES.get(name) !== type) return `the variable $${name}: ${type} is not allowed`;
    if (!rightKind(name, variables[name])) return `the value of $${name} is of the wrong kind`;
  }
  const unnamed = Object.keys(variables).find((name) => !declared.has(name));
  if (unnamed !== undefined) return `the document names no variable $${unnamed}`;

  let why: string | null = null;
  const types = new TypeInfo(jobberSchema);
  visit(
    document,
    visitWithTypeInfo(types, {
      Field(node) {
        const name = node.name.value;
        if (name === '__schema' || name === '__type') why ??= `introspection: ${name}`;
        const type = types.getType();
        if (type && isConnection(getNamedType(type).name) && !firstOf(node, variables)) {
          why ??= `the connection ${name} has no first`;
        }
      },
    }),
  );
  return why;
}

/**
 * Our reading of Jobber's rule (F18), not Jobber's number: each field 1 point; a connection, its
 * `edges`, `nodes` and `pageInfo` (with what is in it) 0; `first` times everything else below a
 * connection, so nested ones multiply; 100 where `first` is missing. Every fragment of a union counts,
 * although a value is of one kind only, so the figure is never below the dearest kind.
 */
export function costOf(query: string, variables: Record<string, unknown>): number {
  const document = parse(query);
  const fragments = new Map(
    document.definitions
      .filter((d): d is FragmentDefinitionNode => d.kind === Kind.FRAGMENT_DEFINITION)
      .map((d) => [d.name.value, d]),
  );
  const cost = (selections: SelectionSetNode, typeName: string): number => {
    let sum = 0;
    for (const node of selections.selections) {
      if (node.kind === Kind.INLINE_FRAGMENT) {
        sum += cost(node.selectionSet, node.typeCondition?.name.value ?? typeName);
      } else if (node.kind === Kind.FRAGMENT_SPREAD) {
        const fragment = fragments.get(node.name.value);
        if (!fragment) throw new Error(`no fragment ${node.name.value}`);
        sum += cost(fragment.selectionSet, fragment.typeCondition.name.value);
      } else {
        const name = node.name.value;
        if (name === '__typename') {
          sum += 1;
          continue;
        }
        const type = jobberSchema.getType(typeName);
        const field =
          isObjectType(type) || isInterfaceType(type) ? type.getFields()[name] : undefined;
        if (!field) throw new Error(`no field ${typeName}.${name}`);
        const inner = getNamedType(field.type).name;
        const below = () => (node.selectionSet ? cost(node.selectionSet, inner) : 0);
        if (isConnection(inner)) sum += (firstOf(node, variables) ?? 100) * below();
        else if (isConnection(typeName) && name === 'pageInfo') continue;
        else if (isConnection(typeName) && (name === 'nodes' || name === 'edges')) sum += below();
        else sum += 1 + below();
      }
    }
    return sum;
  };
  return document.definitions
    .filter((d): d is OperationDefinitionNode => d.kind === Kind.OPERATION_DEFINITION)
    .reduce((sum, operation) => sum + cost(operation.selectionSet, 'Query'), 0);
}
