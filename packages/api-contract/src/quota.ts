// The quotas a procedure can carry (`meta.quota`) and the procedures that must carry them
// (docs/design/part-06.md 4.2, track T06C). A quota is a ceiling on a stored amount; the server
// measures it (`packages/server/src/limits/quota.ts`) and refuses the procedures listed here with
// `402 QUOTA_EXCEEDED` once it is used up. The check `quota-sites` fails when a procedure listed
// here exists in the contract without that `meta.quota`. A part that adds a quota adds its key and
// its procedures here (design 10.1).

/** Quota key -> the procedures that would grow the amount, as `group.name` paths. */
export const QUOTA_SITES = {
  /** Live records. */
  'records.count': ['records.create', 'records.importStart'],
  /** Stored file bytes. */
  'storage.bytes': ['files.uploadStart', 'intake.files.start', 'siteImages.add'],
  /** AI tokens of the calendar month (UTC). */
  'ai.tokens_month': [
    'ai.ask',
    'ai.converse',
    'aiBuilder.propose',
    'assistant.send',
    'assistant.continue',
    'inbox.leads.assessNow',
  ],
  /** Calls of data sources and import previews to outside systems of the calendar month (UTC). */
  'datasources.calls_month': ['dataSources.rows', 'importSchedules.preview'],
  /** Seconds of speech, heard and spoken, of the calendar month (UTC). */
  'voice.seconds_month': ['voice.transcribe', 'voice.speak'],
} as const satisfies Record<string, readonly string[]>;

export type QuotaKey = keyof typeof QUOTA_SITES;

/** The quota keys of `QUOTA_SITES`. */
export const QUOTA_KEYS = Object.keys(QUOTA_SITES) as QuotaKey[];
