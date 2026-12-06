# Launch checklist

One ordered list for the owner. The build fills it in; the acceptance step puts it in its final order.

1. (filled in by the build)

## S012 live email check

Needs a Resend account and API key. Set `RESEND_API_KEY` and `LIVE_EMAIL_TO` (the address that
receives one test message; `EMAIL_FROM` optional, a verified sender), then run
`pnpm test:live email`. Skipped here because no key exists.
