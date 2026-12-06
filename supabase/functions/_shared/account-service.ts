type AccountConfig = {
  url: string; publishableKey: string; adminKey: string; origins: string[];
  fetch?: typeof fetch; now?: () => number;
}

// The payload is inspected only AFTER Supabase Auth validates this same token.
export function recentlyAuthenticated(token: string, owner: string, now: number): boolean {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
    return claims.sub === owner && claims.role === 'authenticated' && Array.isArray(claims.amr) &&
      claims.amr.some((entry: { method?: string; timestamp?: number }) =>
        entry?.method === 'password' && Number.isFinite(entry.timestamp) &&
        now / 1000 - entry.timestamp! >= 0 && now / 1000 - entry.timestamp! <= 300);
  } catch { return false; }
}

export function createAccountHandler(config: AccountConfig) {
  const fetcher = config.fetch ?? fetch;
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('origin');
    const allowed = !origin || config.origins.includes(origin);
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'Vary': 'Origin', 'Access-Control-Allow-Origin': allowed && origin ? origin : 'null',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS' };
    const reply = (status: number, message: string) => Response.json({ message }, { status, headers });
    if (!allowed) return reply(403, 'This app address is not allowed.');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return reply(405, 'Use POST.');
    if (!config.url || !config.publishableKey || !config.adminKey) return reply(503, 'Account deletion is not configured.');
    const auth = request.headers.get('authorization') ?? '';
    if (auth.length > 8192 || !/^Bearer [^\s]+$/i.test(auth)) return reply(401, 'Sign in again before deleting your account.');
    // Small, streamed body limit also covers chunked requests without Content-Length.
    try {
      if (!request.headers.get('content-type')?.includes('application/json')) return reply(400, 'Send JSON confirmation.');
      const reader = request.body?.getReader(); if (!reader) return reply(400, 'Confirmation is required.');
      let text = '', size = 0; const decoder = new TextDecoder();
      try {
        while (true) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.byteLength; if (size > 512) { await reader.cancel(); return reply(413, 'Confirmation is too large.'); }
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } finally { reader.releaseLock(); }
      const body = JSON.parse(text);
      if (!body || Object.keys(body).length !== 1 || body.confirmation !== 'DELETE MY ACCOUNT')
        return reply(400, 'Type DELETE MY ACCOUNT to confirm.');
      const signal = AbortSignal.timeout(15000);
      const userResponse = await fetcher(`${config.url}/auth/v1/user`, {
        headers: { apikey: config.publishableKey, Authorization: auth }, redirect: 'error', signal,
      });
      if (!userResponse.ok) return reply(401, 'Sign in again before deleting your account.');
      const user = await userResponse.json();
      if (typeof user.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(user.id) ||
        !recentlyAuthenticated(auth.slice(7), user.id, (config.now ?? Date.now)()))
        return reply(403, 'Confirm your password again. Deletion requires a password sign-in within five minutes.');
      // Never accept a target ID from the browser. Only the validated caller can be deleted.
      const deletion = await fetcher(`${config.url}/auth/v1/admin/users/${user.id}`, {
        method: 'DELETE', headers: { apikey: config.adminKey, Authorization: `Bearer ${config.adminKey}`,
          'Content-Type': 'application/json' }, body: JSON.stringify({ should_soft_delete: false }), redirect: 'error', signal,
      });
      if (!deletion.ok) return reply(503, 'Account deletion did not complete. Your account may own stored files; contact the app operator before retrying.');
      return reply(200, 'Account deleted.');
    } catch { return reply(503, 'Could not confirm deletion. Check whether you can still sign in before retrying.'); }
  };
}
