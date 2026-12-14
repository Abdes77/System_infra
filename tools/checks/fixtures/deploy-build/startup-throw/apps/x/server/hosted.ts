// A hosted entry that bundles cleanly but throws while it loads: the check names the error
// itself, not the source line that threw it.
if (!process.env.DEPLOY_BUILD_FIXTURE_NEVER_SET) {
  throw new Error('deploy-build fixture failed at start');
}

export default (_req: unknown, res: { end: (text: string) => void }) => res.end('never');
