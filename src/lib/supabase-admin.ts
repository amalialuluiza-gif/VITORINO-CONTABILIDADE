import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdminClient: SupabaseClient | null = null;
let loggedInvalidConfig = false;

const PLACEHOLDER_RE = /^(my_|your_|example|placeholder|changeme|null|undefined)/i;

export function normalizeSupabaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned || PLACEHOLDER_RE.test(cleaned)) return null;

  if (!/^https?:\/\//i.test(cleaned) && /^[a-z0-9-]+\.supabase\.(co|in|net)$/i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || parsed.hostname.includes(' ')) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function normalizeSupabaseKey(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned || PLACEHOLDER_RE.test(cleaned) || cleaned.length < 20) {
    return null;
  }
  return cleaned;
}

export function isSupabaseConfigured(): boolean {
  const rawUrl = process.env.SUPABASE_URL;
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = normalizeSupabaseUrl(rawUrl);
  const key = normalizeSupabaseKey(rawKey);

  if ((rawUrl?.trim() || rawKey?.trim()) && (!url || !key) && !loggedInvalidConfig) {
    loggedInvalidConfig = true;
    console.warn(
      'Configuração do Supabase incompleta ou inválida (SUPABASE_URL deve ser uma URL HTTP/HTTPS válida). Utilizando PostgreSQL integrado.'
    );
  }

  return Boolean(url && key);
}

export function getSupabaseAdmin(): SupabaseClient {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const key = normalizeSupabaseKey(process.env.SUPABASE_SERVICE_ROLE_KEY);

  if (!url || !key) {
    throw new Error(
      'Supabase não configurado: defina uma SUPABASE_URL HTTP/HTTPS válida e SUPABASE_SERVICE_ROLE_KEY.'
    );
  }

  if (!cachedAdminClient) {
    cachedAdminClient = createClient(url, key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return cachedAdminClient;
}

export function createSupabaseAuthClient(): SupabaseClient {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const key =
    normalizeSupabaseKey(process.env.SUPABASE_ANON_KEY) ||
    normalizeSupabaseKey(process.env.SUPABASE_SERVICE_ROLE_KEY);

  if (!url || !key) {
    throw new Error(
      'Supabase Auth não configurado: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (ou SUPABASE_ANON_KEY).'
    );
  }

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
