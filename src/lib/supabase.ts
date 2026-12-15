import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Server-side client for reading published blog content.
// It uses the publishable key, so it has exactly the same access as any visitor:
// row level security only lets it read published posts.

const url = import.meta.env.PUBLIC_SUPABASE_URL;
const key = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const supabaseConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!url || !key) return null;
  client ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}

/**
 * The public address of a file in a public storage bucket, or null if Supabase
 * is not connected. Paths are checked by the database (for example
 * hire_products.datasheet_path), so they need no further encoding here.
 */
export function publicFileUrl(bucket: string, path: string): string | null {
  if (!url) return null;
  return `${url.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${path}`;
}
