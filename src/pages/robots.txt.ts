import type { APIRoute } from 'astro';
import { site } from '../config/site';

// Follows the launch switch in src/config/site.ts. Before launch every crawler
// is blocked. After launch only the private pages are.
export const GET: APIRoute = () => {
  const body = site.launched
    ? `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${site.url}/sitemap.xml\n`
    : `User-agent: *\nDisallow: /\n`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
