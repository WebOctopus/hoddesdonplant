import { getSupabase, publicFileUrl, supabaseConfigured } from './supabase';
import { cleanHtml } from './html';
import { seedCategories, seedProducts } from '../data/seed';

// The hire catalogue: categories and the equipment inside them.
//
// Connected to Supabase, it reads the published rows that row level security
// lets any visitor see. Not connected, it serves the example data in
// src/data/seed.ts so the pages can be built and styled.

export interface HireCategory {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  intro: string | null;
  image_url: string | null;
  image_alt: string | null;
  sort_order: number;
  seo_title: string | null;
  seo_description: string | null;
}

export interface Spec {
  label: string;
  value: string;
}

export interface ProductImage {
  url: string;
  alt: string;
}

/** A PDF technical sheet for a piece of equipment (SG-20261215-01). */
export interface TechSheet {
  /** Opens the PDF in the browser. */
  url: string;
  /** The same file, sent as a download with its own name. */
  downloadUrl: string;
  /** The file name, for example "Kubota U10 technical sheet.pdf". */
  name: string;
  /** In bytes. */
  size: number;
}

export interface HireProduct {
  id: string;
  slug: string;
  category_id: string;
  title: string;
  make: string | null;
  model: string | null;
  summary: string | null;
  description_html: string;
  specs: Spec[];
  suited_for: string[];
  images: ProductImage[];
  /** The PDF technical sheet, if one has been added. Only read on the equipment's own page. */
  datasheet?: TechSheet | null;
  /** Free text such as "From £85 a day". Shown only when set. */
  price_from: string | null;
  featured: boolean;
  sort_order: number;
  updated_at: string | null;
  seo_title: string | null;
  seo_description: string | null;
  /** True only for the example data in src/data/seed.ts. */
  placeholder?: boolean;
  category: HireCategory | null;
}

// Columns are listed explicitly: visitors are only granted these columns.
const CATEGORY_COLUMNS = 'id, slug, name, summary, intro, image_url, image_alt, sort_order, seo_title, seo_description';
const PRODUCT_LIST_COLUMNS =
  'id, slug, category_id, title, make, model, summary, specs, suited_for, images, price_from, featured, sort_order, updated_at';
const PRODUCT_COLUMNS = `${PRODUCT_LIST_COLUMNS}, description_html, seo_title, seo_description, datasheet_path, datasheet_name, datasheet_size`;

const DATASHEET_PATH = /^[0-9a-f-]{36}\/[a-z0-9][a-z0-9-]{0,100}\.pdf$/;

function asTechSheet(row: Row): TechSheet | null {
  const path = row.datasheet_path;
  const name = row.datasheet_name;
  const size = Number(row.datasheet_size);
  if (typeof path !== 'string' || !DATASHEET_PATH.test(path) || typeof name !== 'string' || !name.trim()) return null;
  const url = publicFileUrl('hire-documents', path);
  if (!url) return null;
  return {
    url,
    downloadUrl: `${url}?download=${encodeURIComponent(name.trim())}`,
    name: name.trim(),
    size: Number.isFinite(size) && size > 0 ? size : 0,
  };
}

export const usingExampleData = !supabaseConfigured;

function asSpecs(value: unknown): Spec[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((s): s is Spec => Boolean(s) && typeof s.label === 'string' && typeof s.value === 'string')
    .map((s) => ({ label: s.label, value: s.value }));
}

function asImages(value: unknown): ProductImage[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((i): i is ProductImage => Boolean(i) && typeof i.url === 'string' && /^https:\/\//.test(i.url))
    .map((i) => ({ url: i.url, alt: typeof i.alt === 'string' ? i.alt : '' }));
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

type Row = Record<string, unknown>;

function toProduct(row: Row, categories: HireCategory[]): HireProduct {
  const categoryId = String(row.category_id ?? '');
  return {
    id: String(row.id),
    slug: String(row.slug),
    category_id: categoryId,
    title: String(row.title),
    make: (row.make as string | null) ?? null,
    model: (row.model as string | null) ?? null,
    summary: (row.summary as string | null) ?? null,
    description_html: cleanHtml(String(row.description_html ?? '')),
    specs: asSpecs(row.specs),
    suited_for: asStrings(row.suited_for),
    images: asImages(row.images),
    datasheet: asTechSheet(row),
    price_from: (row.price_from as string | null) ?? null,
    featured: Boolean(row.featured),
    sort_order: Number(row.sort_order ?? 0),
    updated_at: (row.updated_at as string | null) ?? null,
    seo_title: (row.seo_title as string | null) ?? null,
    seo_description: (row.seo_description as string | null) ?? null,
    category: categories.find((c) => c.id === categoryId) ?? null,
  };
}

export async function listCategories(): Promise<HireCategory[]> {
  const supabase = getSupabase();
  if (!supabase) return seedCategories;

  const { data, error } = await supabase
    .from('hire_categories')
    .select(CATEGORY_COLUMNS)
    .eq('status', 'published')
    .order('sort_order')
    .order('name');
  if (error) {
    console.error('listCategories failed:', error.message);
    return [];
  }
  return (data ?? []) as HireCategory[];
}

export async function getCategory(slug: string): Promise<HireCategory | null> {
  const categories = await listCategories();
  return categories.find((c) => c.slug === slug) ?? null;
}

export async function listProducts(
  options: { categoryId?: string; featured?: boolean; limit?: number } = {},
): Promise<HireProduct[]> {
  const supabase = getSupabase();
  if (!supabase) {
    let items = seedProducts;
    if (options.categoryId) items = items.filter((p) => p.category_id === options.categoryId);
    if (options.featured) items = items.filter((p) => p.featured);
    return options.limit ? items.slice(0, options.limit) : items;
  }

  let query = supabase
    .from('hire_products')
    .select(PRODUCT_LIST_COLUMNS)
    .eq('status', 'published')
    .order('sort_order')
    .order('title')
    .limit(options.limit ?? 500);
  if (options.categoryId) query = query.eq('category_id', options.categoryId);
  if (options.featured) query = query.eq('featured', true);

  const [{ data, error }, categories] = await Promise.all([query, listCategories()]);
  if (error) {
    console.error('listProducts failed:', error.message);
    return [];
  }
  return ((data ?? []) as Row[]).map((row) => toProduct(row, categories));
}

export async function getProduct(categorySlug: string, productSlug: string): Promise<HireProduct | null> {
  const supabase = getSupabase();
  if (!supabase) {
    return seedProducts.find((p) => p.slug === productSlug && p.category?.slug === categorySlug) ?? null;
  }

  const categories = await listCategories();
  const category = categories.find((c) => c.slug === categorySlug);
  if (!category) return null;

  const { data, error } = await supabase
    .from('hire_products')
    .select(PRODUCT_COLUMNS)
    .eq('category_id', category.id)
    .eq('slug', productSlug)
    .eq('status', 'published')
    .maybeSingle();
  if (error) {
    console.error('getProduct failed:', error.message);
    return null;
  }
  return data ? toProduct(data as Row, categories) : null;
}

export function productPath(product: HireProduct): string {
  return `/hire/${product.category?.slug ?? 'equipment'}/${product.slug}`;
}

export function productName(product: HireProduct): string {
  return product.title;
}

/** "Takeuchi TB216" when both are known, otherwise whichever is set. */
export function makeAndModel(product: HireProduct): string {
  return [product.make, product.model].filter(Boolean).join(' ');
}
