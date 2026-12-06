declare module 'cloudflare:node' {
  export function httpServerHandler(serverOrOptions: unknown): {
    fetch: (
      request: Request,
      env?: Record<string, unknown>,
      ctx?: unknown
    ) => Promise<Response>;
  };
}

declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
}
