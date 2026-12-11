// Shapes and limits of the hire catalogue tables, shared by the equipment editor
// and the spreadsheet import. The limits match the check constraints in
// supabase/migrations/20261211104404_hire_catalogue.sql, so the editor can refuse
// a save in plain words before the database would.

export type Status = 'draft' | 'published';

export interface CategoryRow {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  intro: string | null;
  image_url: string | null;
  image_alt: string | null;
  sort_order: number;
  status: Status;
  seo_title: string | null;
  seo_description: string | null;
  updated_at: string | null;
}

export interface Spec {
  label: string;
  value: string;
}

export interface Photo {
  url: string;
  alt: string;
}

export interface ProductRow {
  id: string;
  category_id: string;
  slug: string;
  title: string;
  make: string | null;
  model: string | null;
  summary: string | null;
  description_html: string;
  specs: Spec[];
  suited_for: string[];
  images: Photo[];
  price_from: string | null;
  featured: boolean;
  sort_order: number;
  status: Status;
  seo_title: string | null;
  seo_description: string | null;
  updated_at: string | null;
}

export type ProductListRow = Pick<
  ProductRow,
  'id' | 'category_id' | 'slug' | 'title' | 'make' | 'model' | 'status' | 'featured' | 'sort_order' | 'updated_at'
>;

export const CATEGORY_COLUMNS =
  'id, slug, name, summary, intro, image_url, image_alt, sort_order, status, seo_title, seo_description, updated_at';
export const PRODUCT_LIST_COLUMNS = 'id, category_id, slug, title, make, model, status, featured, sort_order, updated_at';
export const PRODUCT_COLUMNS =
  'id, category_id, slug, title, make, model, summary, description_html, specs, suited_for, images, price_from, featured, sort_order, status, seo_title, seo_description, updated_at';

export const LIMIT = {
  categorySlug: 60,
  categoryName: 60,
  categorySummary: 220,
  intro: 1200,
  productSlug: 90,
  title: 120,
  make: 60,
  model: 60,
  productSummary: 320,
  description: 100_000,
  specs: 40,
  specLabel: 60,
  specValue: 120,
  suited: 20,
  suitedItem: 60,
  photos: 12,
  alt: 220,
  price: 60,
  seoTitle: 80,
  seoDescription: 220,
  position: 9999,
};
