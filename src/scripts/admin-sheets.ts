// Spreadsheet export and import for the equipment editor (CSV files).
//
// Rules agreed with Web Octopus, 11 Dec 2026:
//   - rows are matched by web address: an existing one is updated, a new one is added;
//   - an import never deletes anything;
//   - every new or changed row is saved as a draft, even one that is on the website now;
//   - an empty cell, or a missing column, leaves what is saved alone;
//   - a row identical to what is saved is left untouched (it keeps its status);
//   - everything is checked against the database limits first, and the file is
//     saved all or nothing, in one request;
//   - up to 500 rows a file.
// Photos are referred to by their file name in the shared Photos library.
//
// This file has no page code in it: the equipment editor calls planImport() to
// see what a file would change, shows that, and saves plan.payload on request.

import Papa from 'papaparse';
import { slugify } from './admin-core';
import { LIMIT, type CategoryRow, type Photo, type ProductRow, type Spec } from './admin-catalogue';

export type SheetKind = 'categories' | 'products';

export interface LibraryPhoto {
  file_name: string;
  alt: string | null;
  url: string;
}

export interface SheetContext {
  categories: CategoryRow[];
  products: ProductRow[];
  library: LibraryPhoto[];
  /** Addresses starting with this are files in our own bucket and may be used as they are. */
  bucketPrefix: string;
  /** Turns description HTML into exactly what the editor itself would save. */
  normaliseHtml(html: string): string;
}

export interface RowResult {
  /** The row number the spreadsheet shows (the headings are row 1). */
  row: number;
  name: string;
  slug: string;
  action: 'new' | 'update' | 'same' | 'error';
  /** Column headings whose values change. */
  changes: string[];
  errors: string[];
  /** On the website now, so saving it puts it back to draft. */
  live: boolean;
  /** Categories only: published equipment that going to draft hides. */
  hides: number;
}

export interface ImportPlan {
  kind: SheetKind;
  rows: RowResult[];
  /** Problems with the file as a whole. Nothing can be saved while there are any. */
  fileErrors: string[];
  ignoredColumns: string[];
  /** Complete rows to upsert on slug, every one a draft. */
  payload: Record<string, unknown>[];
  /** For each row in payload: its updated_at when checked, or null when it must still be new. */
  expected: Map<string, string | null>;
}

export const MAX_ROWS = 500;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

const CATEGORY_HEADERS = [
  'Web address',
  'Name',
  // The web address of the main category a subcategory is in. Empty for a main category.
  'Main category',
  'Summary',
  'Introduction',
  'Picture',
  'Picture description',
  'Position',
  'Search title',
  'Search description',
  'Status',
];

const PRODUCT_HEADERS = [
  'Web address',
  'Name',
  'Category',
  'Make',
  'Model',
  'Summary',
  'Description',
  'Specifications',
  'Suited to',
  'Photos',
  'Price',
  'Home page',
  'Position',
  'Search title',
  'Search description',
  'Status',
];

export const SHEETS: Record<SheetKind, { headers: string[]; file: string; one: string; many: string }> = {
  categories: { headers: CATEGORY_HEADERS, file: 'categories', one: 'category', many: 'categories' },
  products: { headers: PRODUCT_HEADERS, file: 'equipment', one: 'piece of equipment', many: 'pieces of equipment' },
};

// Other headings people are likely to use for the same column.
const ALIASES: Record<string, string> = {
  slug: 'web address',
  'web-address': 'web address',
  group: 'main category',
  parent: 'main category',
  'parent category': 'main category',
  title: 'name',
  intro: 'introduction',
  image: 'picture',
  'picture file': 'picture',
  'image description': 'picture description',
  'picture alt': 'picture description',
  specs: 'specifications',
  'suited for': 'suited to',
  images: 'photos',
  'price from': 'price',
  featured: 'home page',
  'feature on home page': 'home page',
  'feature on the home page': 'home page',
  'sort order': 'position',
  'seo title': 'search title',
  'seo description': 'search description',
};

const PRODUCT_ONLY = ['category', 'make', 'model', 'description', 'specifications', 'suited to', 'photos', 'price', 'home page'];
const CATEGORY_ONLY = ['introduction', 'picture', 'picture description', 'main category'];

const CATEGORY_LABELS: Record<string, string> = {
  name: 'Name',
  parent_id: 'Main category',
  summary: 'Summary',
  intro: 'Introduction',
  image_url: 'Picture',
  image_alt: 'Picture description',
  sort_order: 'Position',
  seo_title: 'Search title',
  seo_description: 'Search description',
};

const PRODUCT_LABELS: Record<string, string> = {
  title: 'Name',
  category_id: 'Category',
  make: 'Make',
  model: 'Model',
  summary: 'Summary',
  description_html: 'Description',
  specs: 'Specifications',
  suited_for: 'Suited to',
  images: 'Photos',
  price_from: 'Price',
  featured: 'Home page',
  sort_order: 'Position',
  seo_title: 'Search title',
  seo_description: 'Search description',
};

// ------------------------------------------------------------------ cells

const key = (header: string) => header.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/\s+/g, ' ');
const canonical = (header: string) => ALIASES[key(header)] ?? key(header);

/**
 * A spreadsheet treats a cell starting with = + - @ as a formula. Exported cells
 * that start like that get an apostrophe in front, so opening the file never runs
 * anything; the import takes the apostrophe off again.
 */
const guard = (cell: string) => (/^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell);
const unguard = (cell: string) => (/^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell);

const lines = (value: string) =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const short = (value: string, max = 40) => (value.length > max ? `${value.slice(0, max - 3)}...` : value);
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Only tags the description box knows count, so "<2 m" or "<note>" stay plain text.
const looksLikeHtml = (value: string) =>
  /<\/?(p|br|h[1-6]|ul|ol|li|strong|b|em|i|u|s|a|div|span|table|thead|tbody|tr|td|th)(\s[^>]*)?\/?>/i.test(value);

/**
 * Commas, or semicolons from a spreadsheet set up for mainland Europe, or tabs.
 * Read from the headings row, which has no separators inside its own cells.
 */
function separatorOf(text: string): string {
  const headings = text.split(/\r?\n/, 1)[0] ?? '';
  const counts = [',', ';', '\t'].map((s) => [s, headings.split(s).length - 1] as const);
  const [best, count] = counts.reduce((a, b) => (b[1] > a[1] ? b : a));
  return count > 0 ? best : ',';
}

/** Plain text with a blank line between paragraphs becomes paragraphs. */
export function textToHtml(value: string): string {
  return value
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Values compare equal when they would save the same thing. */
function same(a: unknown, b: unknown): boolean {
  const tidy = (v: unknown): unknown => (v === '' || v === undefined ? null : v);
  return JSON.stringify(tidy(a)) === JSON.stringify(tidy(b));
}

const tidySpecs = (specs: unknown): Spec[] =>
  Array.isArray(specs) ? specs.map((s: Partial<Spec>) => ({ label: s?.label ?? '', value: s?.value ?? '' })) : [];
const tidyPhotos = (photos: unknown): Photo[] =>
  Array.isArray(photos) ? photos.map((p: Partial<Photo>) => ({ url: p?.url ?? '', alt: p?.alt ?? '' })) : [];

// ---------------------------------------------------------------- photos

class PhotoFinder {
  private byName = new Map<string, LibraryPhoto>();
  private byStem = new Map<string, LibraryPhoto[]>();
  private byUrl = new Map<string, LibraryPhoto>();

  constructor(private ctx: SheetContext) {
    for (const photo of ctx.library) {
      const name = photo.file_name.trim().toLowerCase();
      this.byName.set(name, photo);
      const stem = name.replace(/\.[a-z0-9]{1,5}$/, '');
      this.byStem.set(stem, [...(this.byStem.get(stem) ?? []), photo]);
      this.byUrl.set(photo.url, photo);
    }
  }

  /** The library name for an address, or the address itself when the photo is not in the library. */
  nameOf(url: string): string {
    return this.byUrl.get(url)?.file_name ?? url;
  }

  altOf(url: string): string | null {
    return this.byUrl.get(url)?.alt ?? null;
  }

  /** A library file name (the extension may be left off) or one of our own addresses. */
  urlOf(name: string): string | null {
    if (name.startsWith(this.ctx.bucketPrefix) && !/\s/.test(name)) return name;
    const wanted = name.trim().toLowerCase();
    const exact = this.byName.get(wanted);
    if (exact) return exact.url;
    const stems = this.byStem.get(wanted);
    return stems?.length === 1 ? stems[0]!.url : null;
  }
}

// ---------------------------------------------------------------- export

/** The rows of a spreadsheet, headings first, ready for toCsv(). */
export function exportCategories(ctx: SheetContext): string[][] {
  const photos = new PhotoFinder(ctx);
  const slugOf = new Map(ctx.categories.map((c) => [c.id, c.slug]));
  return [
    CATEGORY_HEADERS,
    ...ctx.categories.map((c) => [
      c.slug,
      c.name,
      c.parent_id ? slugOf.get(c.parent_id) ?? '' : '',
      c.summary ?? '',
      c.intro ?? '',
      c.image_url ? photos.nameOf(c.image_url) : '',
      c.image_alt ?? '',
      String(c.sort_order),
      c.seo_title ?? '',
      c.seo_description ?? '',
      c.status === 'published' ? 'Published' : 'Draft',
    ]),
  ];
}

export function exportProducts(ctx: SheetContext): string[][] {
  const photos = new PhotoFinder(ctx);
  const order = new Map(ctx.categories.map((c, i) => [c.id, i]));
  const slugOf = new Map(ctx.categories.map((c) => [c.id, c.slug]));
  const products = [...ctx.products].sort(
    (a, b) =>
      (order.get(a.category_id) ?? 0) - (order.get(b.category_id) ?? 0) ||
      a.sort_order - b.sort_order ||
      a.title.localeCompare(b.title),
  );
  return [
    PRODUCT_HEADERS,
    ...products.map((p) => [
      p.slug,
      p.title,
      slugOf.get(p.category_id) ?? '',
      p.make ?? '',
      p.model ?? '',
      p.summary ?? '',
      p.description_html ?? '',
      tidySpecs(p.specs)
        .map((s) => `${s.label}: ${s.value}`)
        .join('\n'),
      (p.suited_for ?? []).join('\n'),
      tidyPhotos(p.images)
        .map((i) => (i.alt ? `${photos.nameOf(i.url)} | ${i.alt}` : photos.nameOf(i.url)))
        .join('\n'),
      p.price_from ?? '',
      p.featured ? 'Yes' : 'No',
      String(p.sort_order),
      p.seo_title ?? '',
      p.seo_description ?? '',
      p.status === 'published' ? 'Published' : 'Draft',
    ]),
  ];
}

/** UTF-8 with a byte order mark, so Excel shows £ and accents correctly. */
export function toCsv(rows: string[][]): string {
  return '\uFEFF' + Papa.unparse(rows.map((row) => row.map(guard)), { newline: '\r\n' });
}

/** Reads a CSV file as text. Files saved by older Excel as "CSV" (not UTF-8) are read as Windows text. */
export async function readCsvFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder('windows-1252').decode(buffer);
  }
  return text.replace(/^\uFEFF/, '');
}

// ---------------------------------------------------------------- import

type Draft = Record<string, unknown>;

/** Works out what a file would change, without saving anything. */
export function planImport(kind: SheetKind, text: string, ctx: SheetContext): ImportPlan {
  const plan: ImportPlan = { kind, rows: [], fileErrors: [], ignoredColumns: [], payload: [], expected: new Map() };
  const sheet = SHEETS[kind];
  const known = new Set(sheet.headers.map(key));

  const clean = text.replace(/^\uFEFF/, '');
  const parsed = Papa.parse<string[]>(clean, { delimiter: separatorOf(clean), skipEmptyLines: false });
  for (const error of parsed.errors) {
    if (error.type === 'Quotes') {
      const row = typeof error.row === 'number' ? ` Row ${error.row + 1}:` : '';
      plan.fileErrors.push(`${row} a quote mark (") is not closed, so the file cannot be read reliably.`.trim());
      break;
    }
  }
  const records = parsed.data.map((record) => record.map((cell) => String(cell ?? '').replace(/\r\n?/g, '\n')));
  const headings = records[0] ?? [];

  // ---- the headings row
  const index = new Map<string, number>();
  headings.forEach((heading, i) => {
    const name = canonical(heading);
    if (!name) return;
    if (!known.has(name)) {
      plan.ignoredColumns.push(heading.trim());
      return;
    }
    if (index.has(name)) plan.fileErrors.push(`The column "${heading.trim()}" appears twice. Remove one of them.`);
    index.set(name, i);
  });

  const has = (names: string[]) => names.some((n) => index.has(n) || headings.some((h) => canonical(h) === n));
  if (kind === 'products' && !has(PRODUCT_ONLY) && has(CATEGORY_ONLY)) {
    plan.fileErrors.push('This looks like the categories spreadsheet. Use "Import categories" for it.');
  } else if (kind === 'categories' && has(PRODUCT_ONLY) && !has(CATEGORY_ONLY)) {
    plan.fileErrors.push('This looks like the equipment spreadsheet. Use "Import equipment" for it.');
  } else if (!index.has('web address') && !index.has('name')) {
    plan.fileErrors.push(
      'The first row must hold the column headings, such as "Web address" and "Name". ' +
        'Download the blank template, or export first, to get a file in the right shape.',
    );
  }

  const body = records
    .map((cells, i) => ({ cells, row: i + 1 }))
    .slice(1)
    .filter(({ cells }) => cells.some((cell) => cell.trim()));
  if (body.length > MAX_ROWS) {
    plan.fileErrors.push(`This file has ${body.length} rows. Import up to ${MAX_ROWS} at a time.`);
  }
  if (plan.fileErrors.length) return plan;

  // ---- the rows
  const photos = new PhotoFinder(ctx);
  const seen = new Map<string, number>();
  const savedCategory = new Map(ctx.categories.map((c) => [c.slug, c]));
  const savedProduct = new Map(ctx.products.map((p) => [p.slug, p]));
  let nextPosition = Math.max(0, ...ctx.categories.map((c) => c.sort_order));

  for (const { cells, row } of body) {
    const errors: string[] = [];
    const cell = (name: string) => {
      const i = index.get(name);
      return i === undefined ? '' : unguard((cells[i] ?? '').trim()).trim();
    };
    if (cells.slice(headings.length).some((c) => c.trim())) {
      errors.push('There is text to the right of the last column heading. Move it into a column or delete it.');
    }

    // Web address: the one given, or made from the name.
    const max = kind === 'categories' ? LIMIT.categorySlug : LIMIT.productSlug;
    const given = cell('web address');
    const slug = slugify(given || cell('name'), max);
    if (!slug) errors.push(given ? 'The web address needs letters or numbers in it.' : 'Add a web address or a name.');
    else if (seen.has(slug)) errors.push(`Same web address as row ${seen.get(slug)}. Each row needs its own.`);
    else seen.set(slug, row);

    // ---- read every filled-in cell
    const draft: Draft = {};
    const oneLine = (column: string, field: string, limit: number) => {
      // Line breaks become spaces; nothing else is changed, so an untouched cell still matches.
      const value = cell(column).replace(/\s*\n\s*/g, ' ');
      if (!value) return;
      if (value.length > limit) errors.push(`${label(column)} is ${value.length} characters. The most is ${limit}.`);
      else draft[field] = value;
    };
    const longText = (column: string, field: string, limit: number) => {
      const value = cell(column);
      if (!value) return;
      if (value.length > limit) errors.push(`${label(column)} is ${value.length} characters. The most is ${limit}.`);
      else draft[field] = value;
    };
    const position = () => {
      const value = cell('position');
      if (!value) return;
      if (!/^\d+(\.0+)?$/.test(value) || Number.parseFloat(value) > LIMIT.position) {
        errors.push(`Position must be a whole number from 0 to ${LIMIT.position}. It says "${short(value)}".`);
      } else draft.sort_order = Math.round(Number.parseFloat(value));
    };

    if (kind === 'categories') {
      const saved = slug ? savedCategory.get(slug) ?? null : null;
      oneLine('name', 'name', LIMIT.categoryName);
      // The main category this one goes inside: it must be saved already, and be a main category.
      const main = cell('main category');
      if (main) {
        const wanted = main.toLowerCase();
        const match =
          ctx.categories.find((c) => c.slug === slugify(main, LIMIT.categorySlug)) ??
          ctx.categories.find((c) => c.name.trim().toLowerCase() === wanted);
        if (!match) {
          errors.push(`There is no category "${short(main)}" to put this one in. Use the main category's web address, and import or add it first.`);
        } else if (match.parent_id) {
          errors.push(`"${short(match.name)}" is a subcategory itself, so nothing can go inside it. Use a main category.`);
        } else if (saved && match.id === saved.id) {
          errors.push('A category cannot go inside itself.');
        } else if (saved && ctx.categories.some((c) => c.parent_id === saved.id)) {
          errors.push('This category has subcategories of its own, so it cannot go inside another category.');
        } else draft.parent_id = match.id;
      }
      longText('summary', 'summary', LIMIT.categorySummary);
      longText('introduction', 'intro', LIMIT.intro);
      const picture = cell('picture');
      if (picture) {
        const url = photos.urlOf(picture);
        if (!url) errors.push(`The picture "${short(picture)}" is not in the Photos library. Upload it there first, or check the spelling.`);
        else draft.image_url = url;
      }
      longText('picture description', 'image_alt', LIMIT.alt);
      // A different picture with no description of its own takes the library's description.
      if (draft.image_url && draft.image_url !== saved?.image_url && draft.image_alt === undefined) {
        draft.image_alt = photos.altOf(draft.image_url as string);
      }
      position();
      oneLine('search title', 'seo_title', LIMIT.seoTitle);
      longText('search description', 'seo_description', LIMIT.seoDescription);
      if (!saved && !draft.name && slug) errors.push('A new category needs a name.');

      const base: Draft = saved
        ? {
            slug: saved.slug,
            name: saved.name,
            parent_id: saved.parent_id ?? null,
            summary: saved.summary,
            intro: saved.intro,
            image_url: saved.image_url,
            image_alt: saved.image_alt,
            sort_order: saved.sort_order,
            seo_title: saved.seo_title,
            seo_description: saved.seo_description,
          }
        : {
            slug,
            name: null,
            parent_id: null,
            summary: null,
            intro: null,
            image_url: null,
            image_alt: null,
            sort_order: null,
            seo_title: null,
            seo_description: null,
          };
      if (!saved && draft.sort_order === undefined) draft.sort_order = nextPosition += 10;
      // Going to draft hides its own equipment and everything in its subcategories.
      const inside = saved ? new Set([saved.id, ...ctx.categories.filter((c) => c.parent_id === saved.id).map((c) => c.id)]) : null;
      const hides = inside ? ctx.products.filter((p) => inside.has(p.category_id) && p.status === 'published').length : 0;
      settle(saved, base, draft, CATEGORY_LABELS, hides);
    } else {
      const saved = slug ? savedProduct.get(slug) ?? null : null;
      oneLine('name', 'title', LIMIT.title);

      const category = cell('category');
      if (category) {
        const wanted = category.toLowerCase();
        const match =
          ctx.categories.find((c) => c.slug === slugify(category, LIMIT.categorySlug)) ??
          ctx.categories.find((c) => c.name.trim().toLowerCase() === wanted);
        if (!match) {
          errors.push(`There is no category "${short(category)}". Use a category's web address, and import or add the category first.`);
        } else draft.category_id = match.id;
      }

      oneLine('make', 'make', LIMIT.make);
      oneLine('model', 'model', LIMIT.model);
      longText('summary', 'summary', LIMIT.productSummary);

      const description = cell('description');
      if (description) {
        const html = ctx.normaliseHtml(looksLikeHtml(description) ? description : textToHtml(description));
        if (html.length > LIMIT.description) errors.push('The description is too long. Shorten it.');
        else draft.description_html = html;
      }

      const specsCell = cell('specifications');
      if (specsCell) {
        const specs: Spec[] = [];
        for (const line of lines(specsCell)) {
          const colon = line.indexOf(':');
          const specLabel = colon > 0 ? line.slice(0, colon).trim() : '';
          const value = colon > 0 ? line.slice(colon + 1).trim() : '';
          if (!specLabel || !value) {
            errors.push(`The specification "${short(line)}" needs a label and a value, like "Operating weight: 1,580 kg".`);
          } else if (specLabel.length > LIMIT.specLabel || value.length > LIMIT.specValue) {
            errors.push(
              `The specification "${short(line)}" is too long. Labels can be ${LIMIT.specLabel} characters, values ${LIMIT.specValue}.`,
            );
          } else specs.push({ label: specLabel, value });
        }
        if (specs.length > LIMIT.specs) errors.push(`There are ${specs.length} specifications. The most is ${LIMIT.specs}.`);
        draft.specs = specs;
      }

      const suitedCell = cell('suited to');
      if (suitedCell) {
        const suited = [...new Set(lines(suitedCell))];
        if (suited.length > LIMIT.suited) errors.push(`"Suited to" has ${suited.length} jobs. The most is ${LIMIT.suited}.`);
        const long = suited.find((item) => item.length > LIMIT.suitedItem);
        if (long) errors.push(`"${short(long)}" is too long for "Suited to". Keep each job under ${LIMIT.suitedItem} characters.`);
        draft.suited_for = suited;
      }

      const photosCell = cell('photos');
      if (photosCell) {
        const savedAlt = new Map(tidyPhotos(saved?.images).map((p) => [p.url, p.alt]));
        const list: Photo[] = [];
        for (const line of lines(photosCell)) {
          const bar = line.indexOf('|');
          const name = (bar < 0 ? line : line.slice(0, bar)).trim();
          const alt = bar < 0 ? null : line.slice(bar + 1).trim();
          const url = photos.urlOf(name);
          if (!url) {
            errors.push(`The photo "${short(name)}" is not in the Photos library. Upload it there first, or check the spelling.`);
            continue;
          }
          if (alt && alt.length > LIMIT.alt) {
            errors.push(`The description of "${short(name)}" is ${alt.length} characters. The most is ${LIMIT.alt}.`);
            continue;
          }
          if (list.some((p) => p.url === url)) continue;
          list.push({ url, alt: alt ?? savedAlt.get(url) ?? photos.altOf(url) ?? '' });
        }
        if (list.length > LIMIT.photos) errors.push(`There are ${list.length} photos. The most is ${LIMIT.photos}.`);
        draft.images = list;
      }

      oneLine('price', 'price_from', LIMIT.price);

      const homePage = cell('home page').toLowerCase();
      if (homePage) {
        if (['yes', 'y', 'true', '1', 'x'].includes(homePage)) draft.featured = true;
        else if (['no', 'n', 'false', '0'].includes(homePage)) draft.featured = false;
        else errors.push(`Home page must say Yes or No. It says "${short(homePage)}".`);
      }

      position();
      oneLine('search title', 'seo_title', LIMIT.seoTitle);
      longText('search description', 'seo_description', LIMIT.seoDescription);

      if (!saved && slug) {
        if (!draft.title) errors.push('New equipment needs a name.');
        if (!draft.category_id && !category) errors.push("New equipment needs a category: the category's web address.");
      }

      const base: Draft = saved
        ? {
            category_id: saved.category_id,
            slug: saved.slug,
            title: saved.title,
            make: saved.make,
            model: saved.model,
            summary: saved.summary,
            description_html: saved.description_html,
            specs: tidySpecs(saved.specs),
            suited_for: saved.suited_for ?? [],
            images: tidyPhotos(saved.images),
            price_from: saved.price_from,
            featured: saved.featured,
            sort_order: saved.sort_order,
            seo_title: saved.seo_title,
            seo_description: saved.seo_description,
          }
        : {
            category_id: null,
            slug,
            title: null,
            make: null,
            model: null,
            summary: null,
            description_html: '',
            specs: [],
            suited_for: [],
            images: [],
            price_from: null,
            featured: false,
            sort_order: 0,
            seo_title: null,
            seo_description: null,
          };
      settle(saved, base, draft, PRODUCT_LABELS, 0);
    }

    /** Compares with what is saved and adds the row to the plan. */
    function settle(
      saved: { status: string; updated_at: string | null; description_html?: string; name?: string; title?: string } | null,
      base: Draft,
      draft: Draft,
      labels: Record<string, string>,
      hides: number,
    ): void {
      const name = String(draft.name ?? draft.title ?? saved?.name ?? saved?.title ?? cell('name') ?? '');
      const result: RowResult = { row, name, slug, action: 'same', changes: [], errors, live: false, hides: 0 };
      plan.rows.push(result);
      if (errors.length) {
        result.action = 'error';
        return;
      }

      // Only fields that really change are taken from the file. Everything else is
      // sent exactly as it is saved, so an untouched description stays byte for byte.
      const changed: Draft = {};
      if (saved) {
        for (const field of Object.keys(draft)) {
          const before =
            field === 'description_html' ? ctx.normaliseHtml(String(base.description_html ?? '')) : base[field];
          if (same(draft[field], before)) continue;
          changed[field] = draft[field];
          result.changes.push(labels[field] ?? field);
        }
        if (!result.changes.length) return;
        result.action = 'update';
        result.live = saved.status === 'published';
        result.hides = result.live ? hides : 0;
      } else {
        Object.assign(changed, draft);
        result.action = 'new';
      }

      plan.payload.push({ ...base, ...changed, slug, status: 'draft' });
      plan.expected.set(slug, saved ? saved.updated_at : null);
    }
  }

  return plan;

  function label(column: string): string {
    return SHEETS[kind].headers.find((h) => key(h) === column) ?? column;
  }
}

/** Web addresses changed or added by someone else since the plan was made. */
export function applyCheck(plan: ImportPlan, now: { slug: string; updated_at: string | null }[]): string[] {
  const current = new Map(now.map((row) => [row.slug, row.updated_at]));
  return [...plan.expected]
    .filter(([slug, at]) => (at === null ? current.has(slug) : current.get(slug) !== at))
    .map(([slug]) => slug);
}

