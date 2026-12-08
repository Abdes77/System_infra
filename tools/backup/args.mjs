// The command lines of the backup and rehearsal tools that take only flags (backup:run,
// backup:verify, backup:live, rehearse:recovery): an option a command does not take stops it with
// its usage line and exit code 2, so a mistyped `--log` is never silently ignored. The option is
// cut to 20 characters, so an address pasted by mistake does not reach the log whole.

/**
 * True when every argument of `argv` is one of `allowed`; otherwise logs the first unknown one
 * and `usage: <usage>`, and returns false.
 */
export function checkOptions(argv, allowed, usage, log = console.error) {
  const unknown = argv.find((arg) => !allowed.includes(arg));
  if (unknown === undefined) return true;
  log(`unknown option ${JSON.stringify(unknown.slice(0, 20))}`);
  log(`usage: ${usage}`);
  return false;
}
