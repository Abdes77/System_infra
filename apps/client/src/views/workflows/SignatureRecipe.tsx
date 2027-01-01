// How another system signs a call to an incoming address (docs/HOWTO.md "Call a workflow from
// outside"): the rules in words, the header and one example with `curl`. The example's secret is the
// word `<secret>`: nothing here ever takes the real one.
import { useTranslation } from '@erp/i18n';
import { useId } from 'react';

/** The header of a signed call, as `hook-signature.ts` of the server reads it. */
const HEADER = 'x-erp-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>';

const curlExample = (url: string) => `t=$(date +%s)
body='{"example":true}'
v1=$(printf '%s.%s' "$t" "$body" | openssl dgst -sha256 -hmac '<secret>' | sed 's/^.* //')
curl -X POST '${url}' \\
  -H 'content-type: application/json' \\
  -H "x-erp-signature: t=$t,v1=$v1" \\
  --data-binary "$body"`;

const CODE = 'm-0 rounded-md border bg-muted p-3 font-mono text-xs whitespace-pre-wrap break-all';

export function SignatureRecipe({ url }: { url: string }) {
  const { t } = useTranslation('workflows');
  const title = useId();
  return (
    <section aria-labelledby={title} data-slot="recipe" className="flex min-w-0 flex-col gap-2">
      <h3 id={title} className="text-sm font-bold">
        {t('addresses.recipe.title')}
      </h3>
      <p className="m-0 text-sm">{t('addresses.recipe.send')}</p>
      <p className="m-0 text-sm">{t('addresses.recipe.header')}</p>
      <pre dir="ltr" className={CODE}>
        {HEADER}
      </pre>
      <p className="m-0 text-sm">{t('addresses.recipe.time')}</p>
      <p className="m-0 text-sm">{t('addresses.recipe.answers')}</p>
      <p className="m-0 text-sm">{t('addresses.recipe.example')}</p>
      <pre dir="ltr" data-slot="example" className={CODE}>
        {curlExample(url)}
      </pre>
    </section>
  );
}
