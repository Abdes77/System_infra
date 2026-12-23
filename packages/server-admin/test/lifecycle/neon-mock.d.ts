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
    /** The created projects that are not deleted, each with the name of its database. */
    projects(): NeonMockProject[];
    /** Every Neon call so far; never a header. */
    requests: { method: string; path: string; body?: unknown }[];
    /** The next `times` Neon calls answer `status` (423 is Neon's "locked"). */
    fail(status: number, times?: number): void;
    /** The next `times` project lists name the projects as unavailable instead. */
    hideProjects(times?: number): void;
  }
  export interface NeonMockProject {
    id: string;
    name: string;
    region_id: string;
    pg_version: number;
    history_retention_seconds: number;
    default_endpoint_settings: { suspend_timeout_seconds: number };
    created_at: string;
    updated_at: string;
    database: string;
  }
  export const DEFAULT_PORT: number;
  export const API_PATH: string;
  export function localAdminHost(env?: Record<string, string | undefined>): string;
  export function startNeonMock(options?: {
    port?: number;
    endpointHost?: string;
    readyAfter?: number;
    apiKey?: string;
    maxHistorySeconds?: number;
  }): Promise<NeonMock>;
}
