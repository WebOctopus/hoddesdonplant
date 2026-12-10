// Pages that read from Supabase are rendered on demand and cached briefly at
// Netlify's edge: fast for visitors and Google, and an edit made in the admin
// shows up within about a minute without a rebuild.
export function setContentCacheHeaders(headers: Headers): void {
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  headers.set('Netlify-CDN-Cache-Control', 'public, s-maxage=60, stale-while-revalidate=600');
}
