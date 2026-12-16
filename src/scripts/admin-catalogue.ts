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
  /** The main category this subcategory is in. Empty for a main category (SG-20261216-01). */
  parent_id: string | null;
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
  /** The PDF technical sheet in the hire-documents bucket: all three set, or all null. */
  datasheet_path: string | null;
  datasheet_name: string | null;
  datasheet_size: number | null;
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
  'id, slug, name, summary, intro, image_url, image_alt, sort_order, status, seo_title, seo_description, updated_at, parent_id';
export const PRODUCT_LIST_COLUMNS = 'id, category_id, slug, title, make, model, status, featured, sort_order, updated_at';
export const PRODUCT_COLUMNS =
  'id, category_id, slug, title, make, model, summary, description_html, specs, suited_for, images, datasheet_path, datasheet_name, datasheet_size, price_from, featured, sort_order, status, seo_title, seo_description, updated_at';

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

// ---------- technical sheets (PDF) ----------
// Match the hire-documents bucket and the hire_products.datasheet_* checks
// in SG-20261215-01.

export const DATASHEET_BUCKET = 'hire-documents';
export const DATASHEET_MAX_BYTES = 20 * 1024 * 1024;

export interface Datasheet {
  /** <uploader id>/<base36 time>-<slug>.pdf in the hire-documents bucket. */
  path: string;
  /** Shown to editors and visitors, and used as the download's file name. */
  name: string;
  size: number;
}

/** A plain-words reason the file cannot be used, or null if it is a PDF that fits. */
export async function checkPdf(file: File): Promise<string | null> {
  const looksPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!looksPdf) return `"${file.name}" is not a PDF. Save the technical sheet as a PDF, then upload it.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  if (file.size > DATASHEET_MAX_BYTES) {
    return `"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB. The limit is 20 MB: ask for a smaller copy, or compress it.`;
  }
  // Every PDF starts with "%PDF-", whatever its name says.
  const start = await file.slice(0, 5).text();
  if (start !== '%PDF-') return `"${file.name}" is not a real PDF, even though it is named like one.`;
  return null;
}

/** The part of the storage path made from the file name: lower case letters, numbers and hyphens. */
export function pdfSlug(fileName: string): string {
  const slug = fileName
    .trim()
    .replace(/\.pdf$/i, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return slug || 'technical-sheet';
}

/** The name kept for the file: tidied, at most 160 characters, ending in .pdf. */
export function pdfName(fileName: string): string {
  const base = fileName
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .replace(/\.pdf$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150)
    .trim();
  return `${base || 'Technical sheet'}.pdf`;
}
