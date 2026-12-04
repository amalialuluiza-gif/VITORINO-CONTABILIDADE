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

export function getSupabaseUrl(): string | null {
  return (
    normalizeSupabaseUrl(process.env.SUPABASE_URL) ||
    normalizeSupabaseUrl(process.env.VITE_SUPABASE_URL)
  );
}

export function getSupabaseServiceRoleKey(): string | null {
  return normalizeSupabaseKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabaseAnonKey(): string | null {
  return (
    normalizeSupabaseKey(process.env.SUPABASE_ANON_KEY) ||
    normalizeSupabaseKey(process.env.VITE_SUPABASE_ANON_KEY)
  );
}

export function isSupabaseAuthConfigured(): boolean {
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey() || getSupabaseServiceRoleKey();
  return Boolean(url && key);
}

export function isSupabaseConfigured(): boolean {
  const rawUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = getSupabaseUrl();
  const key = getSupabaseServiceRoleKey();

  if ((rawUrl?.trim() || rawKey?.trim()) && (!url || !key) && !loggedInvalidConfig) {
    loggedInvalidConfig = true;
    console.warn(
      'Configuração completa do Supabase (URL + SERVICE_ROLE_KEY) incompleta ou inválida. Dados operando no PostgreSQL integrado.'
    );
  }

  return Boolean(url && key);
}

export function getSupabaseAdmin(): SupabaseClient {
  const url = getSupabaseUrl();
  const key = getSupabaseServiceRoleKey();

  if (!url || !key) {
    throw new Error(
      'Supabase não configurado: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY válidas.'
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
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey() || getSupabaseServiceRoleKey();

  if (!url || !key) {
    throw new Error(
      'Supabase Auth não configurado: defina SUPABASE_URL e SUPABASE_ANON_KEY (ou SUPABASE_SERVICE_ROLE_KEY).'
    );
  }

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
