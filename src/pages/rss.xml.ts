import type { APIRoute } from 'astro';
import { site } from '../config/site';
import { listPosts } from '../lib/posts';

export const prerender = false;

const escapeXml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const GET: APIRoute = async () => {
  const { posts } = await listPosts({ limit: 30 });

  const items = posts
    .map((post) => {
      const link = `${site.url}/blog/${post.slug}`;
      return [
        '    <item>',
        `      <title>${escapeXml(post.title)}</title>`,
        `      <link>${link}</link>`,
        `      <guid isPermaLink="true">${link}</guid>`,
        post.published_at ? `      <pubDate>${new Date(post.published_at).toUTCString()}</pubDate>` : '',
        post.excerpt ? `      <description>${escapeXml(post.excerpt)}</description>` : '',
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  const body =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rss version="2.0">\n  <channel>\n` +
    `    <title>${escapeXml(site.name)} blog</title>\n` +
    `    <link>${site.url}/blog</link>\n` +
    `    <description>Advice on choosing and using hire equipment from Hoddesdon Plant Hire.</description>\n` +
    `    <language>en-gb</language>\n` +
    (items ? `${items}\n` : '') +
    `  </channel>\n</rss>\n`;

  return new Response(body, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Netlify-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600',
    },
  });
};
