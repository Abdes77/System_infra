// The template seed is plain JavaScript; the tests use the two functions they need from it.
declare module '*/seed/templates.mjs' {
  export const templatesDir: string;
  export function seedTemplate(
    conn: unknown,
    actor: { userId: string | null; staffId: string | null; requestId: string },
    folder: string,
  ): Promise<{ version: number }>;
}
