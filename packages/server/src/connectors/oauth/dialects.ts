// The sign-in dialects (autobuild/SPEC.md Q41.402, design part 41, 8.5): what an advertising vendor
// wants otherwise than the standard authorization code flow of `flow.ts` and `callback.ts`. A
// connector without an entry signs in exactly as before; `google_ads` and `microsoft_ads` are
// standard and have none. The facts are in docs/research/advertising-sign-in.md.
//
// The table is code, never data: it is frozen, holds advertising connectors only and is read
// through `oauthDialect`, so a connector key such as `constructor` names nothing.

export interface OAuthDialect {
  /** Query name of the client id in the authorize URL. Default 'client_id'. */
  clientIdParam?: string;
  /** Query name of the code in the callback. Default 'code'. */
  codeParam?: 'code' | 'auth_code';
  /** 'tiktok': JSON { app_id, secret, auth_code }, answer inside `data`. Default 'form'. */
  token?: 'form' | 'tiktok';
  /** false: no code_challenge and no code_verifier. Default true. */
  pkce?: boolean;
  /** Extra query members of the authorize URL whose values are read from the environment. */
  paramsFromEnv?: Readonly<Record<string, string>>;
}

export const OAUTH_DIALECTS: Readonly<Record<string, OAuthDialect>> = Object.freeze({
  meta_ads: Object.freeze({
    pkce: false,
    paramsFromEnv: Object.freeze({ config_id: 'ADS_META_CONFIG_ID' }),
  }),
  tiktok_ads: Object.freeze({
    clientIdParam: 'app_id',
    codeParam: 'auth_code',
    token: 'tiktok',
    pkce: false,
  }),
  linkedin_ads: Object.freeze({ pkce: false }),
});

/** The dialect of a connector; undefined for every connector that signs in the standard way. */
export function oauthDialect(connector: string): OAuthDialect | undefined {
  return Object.hasOwn(OAUTH_DIALECTS, connector) ? OAUTH_DIALECTS[connector] : undefined;
}
