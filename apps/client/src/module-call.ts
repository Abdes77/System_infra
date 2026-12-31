// How a name of the module catalogue becomes a call (design part 60, 4.3): the one place of this app
// that turns a text into the path of a procedure. Only what the app's own catalogue names is sent;
// the catalogue is a file of its own and is loaded with the first call, never with the shell.
// The staff app has its own function over its own catalogue (apps/admin/src/module-call.ts).
import type { CatalogueEntry } from '@erp/module-registry/catalogue';
import { type ClientContext, type ClientLink, createORPCClient, ORPCError } from '@orpc/client';

/** `RuntimeApi.call`: rejects with `NOT_FOUND`, and sends nothing, for a path nobody may name. */
export type ModuleCall = (procedure: string, input: unknown) => Promise<unknown>;

async function ownCatalogue(): Promise<readonly CatalogueEntry[]> {
  const { default: entries } = await import('@erp/module-registry/catalogue.json');
  // The generator wrote the file from these types; TypeScript reads `kind` in it as `string`.
  return entries as unknown as CatalogueEntry[];
}

/** The calls over `link`, so with its headers. A test hands in a `catalogue` of its own. */
export function moduleCall(
  link: ClientLink<ClientContext>,
  catalogue: () => Promise<readonly CatalogueEntry[]> = ownCatalogue,
): ModuleCall {
  return async (procedure, input) => {
    const [{ catalogueProcedures }, entries] = await Promise.all([
      import('@erp/module-registry/catalogue'),
      catalogue(),
    ]);
    if (!catalogueProcedures(entries).has(procedure)) throw new ORPCError('NOT_FOUND');
    // By its path: a client walked by names would hand `bind` and its like to JavaScript (api.ts).
    const send: (input: unknown) => Promise<unknown> = createORPCClient(link, {
      path: procedure.split('.'),
    });
    return send(input);
  };
}

/**
 * `client`, the oRPC client of `link`, with `call` as a property of its own. The client is a proxy
 * that answers every name, so a `call` set on it would never be read: this one answers it first. It
 * has no `then`: an `await` would take that of the client inside, and go on with that client, whose
 * `call` is a request to a procedure of this name.
 */
export function withCall<C extends object>(
  client: C,
  link: ClientLink<ClientContext>,
): C & { call: ModuleCall } {
  const call = moduleCall(link);
  Object.defineProperty(client, 'call', { value: call, configurable: true });
  return new Proxy(client as C & { call: ModuleCall }, {
    get: (from, key) =>
      key === 'call' ? call : key === 'then' ? undefined : Reflect.get(from, key),
  });
}
