// Stand-ins for tests: a fake of the three routes, a browser's handling of CORS, and the server's
// contract as cases that run against any server. Nothing here is part of the widget.

export { type BrowserPage, browserFetch, type Handle } from './browser-fetch.ts';
export {
  CONTRACT_CASES,
  type ContractCase,
  type ContractTarget,
  INPUT_SAMPLES,
  type Sample,
} from './contract-cases.ts';
export {
  createFakeWidgetServer,
  type FakeMessage,
  type FakeWidgetServer,
  type FakeWidgetServerOptions,
} from './fake-server.ts';
