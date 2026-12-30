// Stand-ins for tests: a fake of the three routes, a browser's handling of CORS, and the server's
// contract as cases that run against any server. Nothing here is part of the widget.

export { type BrowserPage, browserFetch, browserPut, type Handle } from './browser-fetch.ts';
export {
  CONTRACT_CASES,
  type ContractCase,
  type ContractTarget,
  FILE_SAMPLES,
  type FileSample,
  INPUT_SAMPLES,
  type Sample,
} from './contract-cases.ts';
export {
  createFakeWidgetServer,
  type FakeMessage,
  type FakeUpload,
  type FakeWidgetServer,
  type FakeWidgetServerOptions,
  sha256Hex,
} from './fake-server.ts';
