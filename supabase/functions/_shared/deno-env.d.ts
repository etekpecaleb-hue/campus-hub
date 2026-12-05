// The Deno APIs our edge functions use, for type-checking under Node only (never imported).
declare namespace Deno {
  const env: { get(name: string): string | undefined };
  function serve(handler: (req: Request) => Response | Promise<Response>): unknown;
}
