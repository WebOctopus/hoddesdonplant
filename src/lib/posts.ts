import { getSupabase } from './supabase';
import { cleanHtml } from './html';

export interface Category {
  id: string;
  slug: string;
  name: string;
}

export interface Post {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content_html: string;
  cover_image_url: string | null;
  cover_image_alt: string | null;
  category_id: string | null;
  published_at: string | null;
  updated_at: string | null;
  seo_title: string | null;
  seo_description: string | null;
  author_name: string | null;
  category: Category | null;
}

// Columns are listed explicitly: visitors are only granted these columns.
const LIST_COLUMNS =
  'id, slug, title, excerpt, cover_image_url, cover_image_alt, category_id, published_at, updated_at, author_name';
const POST_COLUMNS = `${LIST_COLUMNS}, content_html, seo_title, seo_description`;

export const PAGE_SIZE = 10;

export async function listCategories(): Promise<Category[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase.from('blog_categories').select('id, slug, name').order('name');
  if (error) {
    console.error('listCategories failed:', error.message);
    return [];
  }
  return data ?? [];
}

function attachCategories<T extends { category_id: string | null }>(rows: T[], categories: Category[]) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return rows.map((row) => ({ ...row, category: row.category_id ? (byId.get(row.category_id) ?? null) : null }));
}

export async function listPosts(options: { page?: number; categoryId?: string; limit?: number } = {}): Promise<{
  posts: Post[];
  total: number;
  categories: Category[];
}> {
  const supabase = getSupabase();
  if (!supabase) return { posts: [], total: 0, categories: [] };

  const limit = options.limit ?? PAGE_SIZE;
  const page = Math.max(1, options.page ?? 1);
  const from = (page - 1) * limit;

  let query = supabase
    .from('blog_posts')
    .select(LIST_COLUMNS, { count: 'exact' })
    .eq('status', 'published')
    .lte('published_at', new Date().toISOString())
    .order('published_at', { ascending: false })
    .range(from, from + limit - 1);

  if (options.categoryId) query = query.eq('category_id', options.categoryId);

  const [{ data, error, count }, categories] = await Promise.all([query, listCategories()]);
  if (error) {
    console.error('listPosts failed:', error.message);
    return { posts: [], total: 0, categories };
  }

  const rows = (data ?? []).map((row) => ({ ...row, content_html: '', seo_title: null, seo_description: null }));
  return { posts: attachCategories(rows, categories) as Post[], total: count ?? rows.length, categories };
}

export async function getPost(slug: string): Promise<Post | null> {
  const supabase = getSupabase();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('blog_posts')
    .select(POST_COLUMNS)
    .eq('slug', slug)
    .eq('status', 'published')
    .lte('published_at', new Date().toISOString())
    .maybeSingle();

  if (error) {
    console.error('getPost failed:', error.message);
    return null;
  }
  if (!data) return null;

  const categories = await listCategories();
  const [post] = attachCategories([data], categories) as Post[];
  return { ...post, content_html: cleanHtml(post.content_html) };
}

export function formatDate(iso: string | null): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }).format(
    new Date(iso),
  );
}
