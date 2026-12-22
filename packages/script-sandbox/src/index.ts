// `@erp/script-sandbox` (design part 19, 4.1): server-only. The compiler, the limits and the
// sandbox interface; the local and Cloudflare sandboxes join in later steps.
export { type CompileResult, compileScript } from './compile.ts';
export { sandboxFromEnv } from './env.ts';
export {
  DEFAULT_LIMITS,
  effectiveLimits,
  FIXED_LIMITS,
  LIMIT_CEILINGS,
  type ScriptLimits,
} from './limits.ts';
export {
  type CompileDiagnostic,
  deploymentName,
  type RunRequest,
  type RunResult,
  SandboxUnavailableError,
  type ScriptSandbox,
  ScriptSandboxConfigError,
} from './types.ts';
