// The types of the staff sign-in instance (docs/ARCHITECTURE.md sections 11 and 13).

/** One endpoint of the library: callable from server code; `path` is absent when it has no route. */
export interface StaffAuthEndpoint {
  // biome-ignore lint/suspicious/noExplicitAny: the library's endpoints take and return their own shapes
  (input?: any): Promise<any>;
  path?: string;
  options?: { method?: string | string[] };
}

/** The staff instance, as far as the product and its tests rely on it. */
export interface StaffAuth {
  /** Answers a request below STAFF_AUTH_BASE_PATH. Only `staffAuthRouter` may call it for outside requests. */
  handler(request: Request): Promise<Response>;
  /** Every endpoint the instance registers, by function name. */
  api: Record<string, StaffAuthEndpoint>;
}

export interface StaffAuthDeps {
  /** Delivers a sign-in code; default: the sign-in email through `sendEmail`. */
  sendCode?(message: { email: string; code: string }): Promise<void>;
}

export interface StaffAuthRouter {
  fetch(request: Request): Response | Promise<Response>;
}
