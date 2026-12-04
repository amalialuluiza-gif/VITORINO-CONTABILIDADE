import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function normalizeBrowserSupabaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned || /^(my_|your_|example|placeholder)/i.test(cleaned)) return null;

  if (!/^https?:\/\//i.test(cleaned) && /^[a-z0-9-]+\.supabase\.(co|in|net)$/i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

const supabaseUrl = normalizeBrowserSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
const supabaseAnonKey =
  rawAnonKey.length >= 20 && !/^(my_|your_|example|placeholder)/i.test(rawAnonKey)
    ? rawAnonKey
    : '';

let client: SupabaseClient | null = null;
if (supabaseUrl && supabaseAnonKey) {
  try {
    client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  } catch {
    client = null;
  }
}

export const supabaseClient: SupabaseClient | null = client;

export function isSupabaseBrowserEnabled(): boolean {
  return supabaseClient !== null;
}
