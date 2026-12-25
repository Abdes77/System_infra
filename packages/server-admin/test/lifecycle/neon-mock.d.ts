// The Neon stand-in (`tools/neon-mock/server.mjs`) is plain JavaScript; the branch tests use these
// parts of it.
declare module '*/neon-mock/server.mjs' {
  export interface NeonMock {
    /** The stand-in's address (control routes under `/_mock/`). */
    url: string;
    /** What `NEON_API_URL` is set to. */
    apiUrl: string;
    port: number;
    /** The host every endpoint answers: the local admin database URL's. */
    endpointHost: string;
    close(): Promise<void>;
  }
  export const DEFAULT_PORT: number;
  export const API_PATH: string;
  export function localAdminHost(env?: Record<string, string | undefined>): string;
  export function startNeonMock(options?: {
    port?: number;
    endpointHost?: string;
    readyAfter?: number;
  }): Promise<NeonMock>;
}
