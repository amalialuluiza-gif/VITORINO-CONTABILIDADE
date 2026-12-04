import { AsyncLocalStorage } from 'node:async_hooks';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdminClient: SupabaseClient | null = null;
let loggedInvalidConfig = false;

const PLACEHOLDER_RE = /^(my_|your_|example|placeholder|changeme|null|undefined)/i;
const supabaseUserTokenStorage = new AsyncLocalStorage<string>();

export function runWithSupabaseUserToken<T>(token: string, fn: () => T): T {
  return supabaseUserTokenStorage.run(token, fn);
}

export function getRequestSupabaseUserToken(): string | undefined {
  return supabaseUserTokenStorage.getStore();
}

export function normalizeSupabaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned || PLACEHOLDER_RE.test(cleaned)) return null;

  if (cleaned.startsWith('//')) {
    cleaned = `https:${cleaned}`;
  } else if (!/^https?:\/\//i.test(cleaned) && /^[a-z0-9-]+\.supabase\.(co|in|net)$/i.test(cleaned)) {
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
  const key = normalizeSupabaseKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!key || key.startsWith('sb_publishable_')) {
    return null;
  }
  return key;
}

export function getSupabaseAnonKey(): string | null {
  const explicitAnon =
    normalizeSupabaseKey(process.env.SUPABASE_ANON_KEY) ||
    normalizeSupabaseKey(process.env.VITE_SUPABASE_ANON_KEY);
  if (explicitAnon) return explicitAnon;

  const fallbackKey = normalizeSupabaseKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (fallbackKey && fallbackKey.startsWith('sb_publishable_')) {
    return fallbackKey;
  }
  return null;
}

export function isCloudSqlConfigured(): boolean {
  return Boolean(
    process.env.SQL_HOST?.trim() &&
      process.env.SQL_DB_NAME?.trim() &&
      process.env.SQL_USER?.trim()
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

  if (url && key) {
    return true;
  }

  // Fora do Cloud SQL (ambiente externo apenas com SUPABASE_URL + SUPABASE_ANON_KEY),
  // o Supabase atua também como banco de dados via JWT do usuário autenticado e RLS.
  if (isSupabaseAuthConfigured() && !isCloudSqlConfigured()) {
    return true;
  }

  if ((rawUrl?.trim() || rawKey?.trim()) && (!url || (!key && !getSupabaseAnonKey())) && !loggedInvalidConfig) {
    loggedInvalidConfig = true;
    console.warn(
      'Configuração do Supabase incompleta ou inválida (verifique SUPABASE_URL e chaves).'
    );
  }

  return false;
}

export function getSupabaseAdmin(): SupabaseClient {
  const url = getSupabaseUrl();
  const serviceKey = getSupabaseServiceRoleKey();

  if (url && serviceKey) {
    if (!cachedAdminClient) {
      cachedAdminClient = createClient(url, serviceKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
    }
    return cachedAdminClient;
  }

  const anonKey = getSupabaseAnonKey();
  const userToken = supabaseUserTokenStorage.getStore();
  if (url && anonKey) {
    return createClient(url, anonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      ...(userToken
        ? {
            global: {
              headers: {
                Authorization: `Bearer ${userToken}`,
              },
            },
          }
        : {}),
    });
  }

  throw new Error(
    'Supabase não configurado: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (ou SUPABASE_ANON_KEY com usuário autenticado).'
  );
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
