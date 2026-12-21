export function buildCorsHeaders(req: Request): {
  allowed: boolean;
  headers: Record<string, string>;
} {
  const origin = req.headers.get('origin');
  const rawAllowed = Deno.env.get('GMA_ALLOWED_ORIGINS') || '';
  const allowlist = rawAllowed
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);

  const baseHeaders: Record<string, string> = {
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-gma-bootstrap-token, x-gma-parent-token',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
  };

  if (!origin) {
    return { allowed: true, headers: baseHeaders };
  }

  const isAllowed = allowlist.includes(origin);
  if (!isAllowed) {
    return { allowed: false, headers: baseHeaders };
  }

  return {
    allowed: true,
    headers: {
      ...baseHeaders,
      'Access-Control-Allow-Origin': origin,
    },
  };
}

export function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}
