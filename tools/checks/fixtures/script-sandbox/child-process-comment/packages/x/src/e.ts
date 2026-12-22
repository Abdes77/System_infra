export const load = () =>
  import(/* webpackIgnore: true */ 'node:child_process');
