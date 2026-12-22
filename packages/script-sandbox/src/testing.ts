// `@erp/script-sandbox/testing` (design part 19, 4.1): the local stand-in for tests and
// development tools only. The main entry does not export it; the platform reaches it only through
// `sandboxFromEnv`, which refuses it outside APP_ENV development or test.
export { createLocalSandbox, type LocalSandboxOptions } from './local.ts';
