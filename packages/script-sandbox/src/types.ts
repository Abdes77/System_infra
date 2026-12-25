// Types and errors of the sandbox interface (design part 19, 4.1).
import type { Json } from '@erp/script-sdk';
import type { ScriptLimits } from './limits.ts';

export interface CompileDiagnostic {
  code: string;
  message: string;
  /** 1-based line. */
  line: number;
  /** 1-based column, counted in UTF-16 code units of the line (as editors count). */
  column: number;
}

export interface RunRequest {
  name: string;
  input: Json;
  token: string;
  apiBase: string;
  limits: ScriptLimits;
  run: {
    id: string;
    key: string;
    attempt: number;
    trigger: 'workflow' | 'datasource' | 'test';
    readOnly: boolean;
  };
}

/**
 * How a run ended. `status` `timeout`, the times and every `limit` found outside the script's process
 * are the platform's own finding. An `ok` or `error`, the output, the logs and `calls` are what that
 * process answered: held to the run's limits, but the script's word. Nothing that must be true
 * (billing, rights, the record of what a script did) may rest on them.
 */
export interface RunResult {
  status: 'ok' | 'error' | 'timeout' | 'limit';
  output?: Json;
  logs: string[];
  calls: number;
  cpuMs: number | null;
  wallMs: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface ScriptSandbox {
  readonly kind: 'cloudflare' | 'local' | 'unavailable';
  /** Idempotent for the same name and code. */
  deploy(name: string, js: string): Promise<void>;
  /** Throws SandboxUnavailableError (transient) on 5xx or network failure. */
  run(req: RunRequest): Promise<RunResult>;
  /** A missing name is not an error. */
  remove(name: string): Promise<void>;
}

export class SandboxUnavailableError extends Error {
  readonly code = 'sandbox_unavailable';
  constructor(message = 'the script sandbox is not available') {
    super(message);
    this.name = 'SandboxUnavailableError';
  }
}

export class ScriptSandboxConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScriptSandboxConfigError';
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `'erp-s-'` + the version UUID's 32 lower-case hex digits. */
export function deploymentName(versionId: string): string {
  if (typeof versionId !== 'string' || !UUID.test(versionId)) {
    throw new TypeError('deploymentName needs a UUID');
  }
  return `erp-s-${versionId.replaceAll('-', '').toLowerCase()}`;
}
