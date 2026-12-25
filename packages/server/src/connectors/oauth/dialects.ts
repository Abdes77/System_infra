// The sign-in dialects (autobuild/SPEC.md Q41.402, design part 41, 8.5; design part 58, 7.3): what
// a connector's sign-in needs otherwise than the standard authorization code flow of `flow.ts`,
// `callback.ts`, `refresh.ts` and `store.ts`. A connector without an entry signs in exactly as
// before; `google_ads`, `microsoft_ads` and the calendars are standard and have none. The facts are
// in docs/research/advertising-sign-in.md and docs/research/posts-sign-in.md.
//
// The table is code, never data: it is frozen, holds the connectors of advertising and of posting
// and is read through `oauthDialect`, so a connector key such as `constructor` names nothing.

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
  /**
   * true: `refresh_token_expires_in` of an answer is the seconds until the refresh token ends
   * (`OAuthTokens.refreshEndsAt`). Default false: the member is not looked at.
   */
  refreshEnd?: boolean;
  /**
   * true: of the `scope` an answer names, parted by blanks or commas, only what the connector asks
   * for is kept. Default false: every well-formed word is, parted by blanks.
   */
  onlyAsked?: boolean;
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
  meta_social: Object.freeze({
    pkce: false,
    paramsFromEnv: Object.freeze({ config_id: 'POSTS_META_CONFIG_ID' }),
    onlyAsked: true,
  }),
  linkedin_social: Object.freeze({ pkce: false, refreshEnd: true, onlyAsked: true }),
  // PKCE stays on, and nothing else differs from the standard.
  google_business: Object.freeze({ refreshEnd: true, onlyAsked: true }),
});

/** The dialect of a connector; undefined for every connector that signs in the standard way. */
export function oauthDialect(connector: string): OAuthDialect | undefined {
  return Object.hasOwn(OAUTH_DIALECTS, connector) ? OAUTH_DIALECTS[connector] : undefined;
}
