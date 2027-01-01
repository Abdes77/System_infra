// How a name of the module catalogue becomes a call (design part 60, 4.3): the one place of this app
// that turns a text into the path of a procedure. Only what the app's own catalogue names is sent;
// the catalogue is a file of its own and is loaded with the first call, never with the shell.
// The staff app has its own function over its own catalogue (apps/admin/src/module-call.ts).
import type { CatalogueEntry } from '@erp/module-registry/catalogue';
import { type ClientContext, type ClientLink, createORPCClient, ORPCError } from '@orpc/client';

/**
 * `RuntimeApi.call`: rejects with `NOT_FOUND`, and sends nothing, for a path nobody may name and for a
 * call whose person is no longer the one signed in.
 */
export type ModuleCall = (procedure: string, input: unknown) => Promise<unknown>;

async function ownCatalogue(): Promise<readonly CatalogueEntry[]> {
  const { default: entries } = await import('@erp/module-registry/catalogue.json');
  // The generator wrote the file from these types; TypeScript reads `kind` in it as `string`.
  return entries as unknown as CatalogueEntry[];
}

/** For whom a client calls. Nothing in it may be left out: what forgets it does not compile. */
export interface Caller {
  /**
   * Who is signed in now: gives the question whether that is so still, `false` once somebody else is
   * or a session ended in this tab (`OwnCache.mine` of `@erp/runtime`).
   */
  look(): () => boolean;
  /** The client of a preview sends no operation, whatever the page or the runtime above it says. */
  preview: boolean;
}

/** The calls over `link`, so with its headers. A test hands in a `catalogue` of its own. */
export function moduleCall(
  link: ClientLink<ClientContext>,
  { look, preview }: Caller,
  catalogue: () => Promise<readonly CatalogueEntry[]> = ownCatalogue,
): ModuleCall {
  return async (procedure, input) => {
    // Before anything is waited for: the call is of the person who made it.
    const mine = look();
    const [{ catalogueProcedures }, entries] = await Promise.all([
      import('@erp/module-registry/catalogue'),
      catalogue(),
    ]);
    if (!catalogueProcedures(entries).has(procedure)) throw new ORPCError('NOT_FOUND');
    // Also one that a view names too, and one whose operation is retired.
    if (preview && entries.some((e) => e.kind === 'operation' && e.procedure === procedure)) {
      throw new ORPCError('NOT_FOUND');
    }
    // By its path: a client walked by names would hand `bind` and its like to JavaScript (api.ts).
    const send: (input: unknown) => Promise<unknown> = createORPCClient(link, {
      path: procedure.split('.'),
    });
    // The catalogue may have come late. Nothing is awaited between this look and the send: it would
    // go out under the session of whoever signed in meanwhile.
    if (!mine()) throw new ORPCError('NOT_FOUND');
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
  caller: Caller,
): C & { call: ModuleCall } {
  const call = moduleCall(link, caller);
  Object.defineProperty(client, 'call', { value: call, configurable: true });
  return new Proxy(client as C & { call: ModuleCall }, {
    get: (from, key) =>
      key === 'call' ? call : key === 'then' ? undefined : Reflect.get(from, key),
  });
}
