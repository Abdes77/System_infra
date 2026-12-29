// For the entries that try what a document must not be able to do (process-tasks.ts).

/** What an attempt gives: `done`, or the code or name of the error that refused it. */
export async function attempt(what: () => unknown): Promise<string> {
  try {
    await what();
    return 'done';
  } catch (error) {
    const { code, name, message } = error as NodeJS.ErrnoException;
    return code ?? (message.includes('is closed in the reading process') ? 'closed' : name);
  }
}

interface RawHandle {
  connect(request: object, address: string, port?: number): number;
  shutdown(request: object): number;
}
export type RawClass = new (kind: number) => RawHandle;

/** Connects with a handle of Node itself, under the class whose `connect` is closed. The request
 * such a call needs has a class of its own, which a socket shows when it is ended. */
export async function connectRaw(Raw: RawClass, ...to: [string, number?]): Promise<object> {
  const { Socket } = await import('node:net');
  const probe = new Raw(0);
  const request = new Promise<object>((given) => {
    probe.shutdown = (one) => {
      given(one);
      return 0;
    };
  });
  new Socket({ handle: probe, readable: false } as object).end();
  const Request = (await request).constructor as new () => { oncomplete?: (code: number) => void };
  const own = new Request();
  const code = new Promise<number>((done) => {
    own.oncomplete = done;
  });
  const handle = new Raw(0);
  const failed = handle.connect(own, ...to) || (await code);
  if (failed) throw new Error(`the raw handle failed with ${failed}`);
  return handle;
}
