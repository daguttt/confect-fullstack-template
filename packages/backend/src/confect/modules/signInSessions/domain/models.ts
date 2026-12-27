import * as Schema from 'effect/Schema';

/**
 * The app's refresh token, kept where no page script can read it. `__Host-`
 * pins it to the exact app host, `Secure` and `Path=/`.
 */
export const REFRESH_TOKEN_COOKIE = '__Host-app-refresh-token';

/**
 * AuthKit renews on a page load only when this readable cookie names its
 * client ID. It holds no secret.
 */
export const SESSION_MARKER_COOKIE = 'workos-has-session';

/** Never outlives what WorkOS accepts: its longest session is 365 days. */
export const SESSION_COOKIE_MAX_AGE = '365 days';

/** The authenticate body AuthKit sends after a sign-in redirect. */
export const ExchangeCodeDtoSchema = Schema.Struct({
  grant_type: Schema.Literal('authorization_code'),
  client_id: Schema.String,
  code: Schema.String,
  code_verifier: Schema.String,
});

/** The authenticate body AuthKit sends to renew; the token comes from the cookie. */
export const RenewDtoSchema = Schema.Struct({
  grant_type: Schema.Literal('refresh_token'),
  client_id: Schema.String,
  organization_id: Schema.optional(Schema.String),
});

export const AuthenticateDtoSchema = Schema.Union([
  ExchangeCodeDtoSchema,
  RenewDtoSchema,
]);

/** WorkOS's answer to an authenticate call, as it sent it. */
export type WorkOSReply = {
  readonly status: number;
  readonly body: Readonly<Record<string, unknown>>;
};

/** What happens to the refresh-token cookie after WorkOS answers. */
export type RefreshTokenChange =
  | { readonly _tag: 'Keep' }
  | { readonly _tag: 'Set'; readonly refreshToken: string }
  | { readonly _tag: 'Clear' };

/** How an authenticate call ended, for the route to encode. */
export type AuthenticateOutcome =
  | {
      /** WorkOS's reply without any refresh token, and the cookie change. */
      readonly _tag: 'WorkOSReplied';
      readonly status: number;
      readonly body: Readonly<Record<string, unknown>>;
      readonly refreshToken: RefreshTokenChange;
    }
  /** A renewal from a browser with no cookie; WorkOS is not called. */
  | { readonly _tag: 'NoRefreshToken' }
  /** WorkOS could not be reached; the cookie stays for AuthKit's retry. */
  | { readonly _tag: 'WorkOSUnreachable' };
