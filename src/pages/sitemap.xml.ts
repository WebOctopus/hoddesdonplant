import type { APIRoute } from 'astro';
import { site } from '../config/site';
import { areas } from '../data/areas';
import { listCategories, listProducts, productPath } from '../lib/catalogue';
import { getSupabase } from '../lib/supabase';

// Built on request so new equipment and published articles are always included.
export const prerender = false;

const staticPaths = ['/', '/hire', '/areas', ...areas.map((a) => `/areas/${a.slug}`), '/about', '/contact', '/blog', '/privacy', '/terms'];

const escapeXml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const GET: APIRoute = async () => {
  const entries: { loc: string; lastmod?: string }[] = staticPaths.map((path) => ({
    loc: new URL(path, site.url).href,
  }));

  const [categories, products] = await Promise.all([listCategories(), listProducts()]);
  for (const category of categories) entries.push({ loc: `${site.url}/hire/${category.slug}` });
  for (const product of products) {
    // Example listings from src/data/seed.ts never go in the sitemap.
    if (product.placeholder) continue;
    entries.push({ loc: `${site.url}${productPath(product)}`, lastmod: product.updated_at?.slice(0, 10) });
  }

  const supabase = getSupabase();
  if (supabase) {
    const { data: posts } = await supabase
      .from('blog_posts')
      .select('slug, category_id, published_at, updated_at')
      .eq('status', 'published')
      .lte('published_at', new Date().toISOString())
      .order('published_at', { ascending: false })
      .limit(5000);

    for (const post of posts ?? []) {
      entries.push({
        loc: `${site.url}/blog/${post.slug}`,
        lastmod: (post.updated_at ?? post.published_at ?? undefined)?.slice(0, 10),
      });
    }

    const usedCategories = new Set((posts ?? []).map((p) => p.category_id).filter(Boolean));
    if (usedCategories.size > 0) {
      const { data: blogCategories } = await supabase.from('blog_categories').select('id, slug');
      for (const category of blogCategories ?? []) {
        if (usedCategories.has(category.id)) entries.push({ loc: `${site.url}/blog/category/${category.slug}` });
      }
    }
  }

  const body =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    entries
      .map((e) => `  <url><loc>${escapeXml(e.loc)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</url>`)
      .join('\n') +
    `\n</urlset>\n`;

  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Netlify-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600',
    },
  });
};
