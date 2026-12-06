declare module 'cloudflare:node' {
  export function httpServerHandler(serverOrOptions: unknown): {
    fetch: (
      request: Request,
      env?: Record<string, unknown>,
      ctx?: unknown
    ) => Promise<Response>;
  };
}
