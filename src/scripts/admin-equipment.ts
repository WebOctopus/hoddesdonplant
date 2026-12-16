// The private equipment editor at /admin: hire categories and the equipment in
// them. It talks to Supabase directly from the browser using the signed-in
// editor's own session. What an editor may do is enforced by row level security
// in the database, not by this file. The limits below match the database, so a
// save is refused here, in plain words, before the database would refuse it.

import {
  Problem,
  createRichText,
  formatDateTime,
  normaliseRichText,
  slugify,
  startAdmin,
  type Admin,
  type RichText,
} from './admin-core';
import {
  CATEGORY_COLUMNS,
  DATASHEET_BUCKET,
  LIMIT,
  PRODUCT_COLUMNS,
  PRODUCT_LIST_COLUMNS,
  checkPdf,
  pdfName,
  pdfSlug,
  type CategoryRow,
  type Datasheet,
  type Photo,
  type ProductListRow,
  type ProductRow,
  type Spec,
  type Status,
} from './admin-catalogue';
import { addToLibrary, fetchLibrary, mediaUrl, nameKey, type MediaRow } from './admin-media';
import {
  MAX_FILE_BYTES,
  SHEETS,
  applyCheck,
  exportCategories,
  exportProducts,
  planImport,
  plural,
  readCsvFile,
  toCsv,
  type ImportPlan,
  type SheetContext,
  type SheetKind,
} from './admin-sheets';

const BUCKET = 'hire-images';

const CATEGORY_MESSAGES = {
  '23505': 'Another category already uses that web address. Change it and save again.',
  '23503':
    'This category still has equipment or subcategories in it. Move them somewhere else, or delete them, then try again.',
};

// Saving a category: the database's own answers about where it sits (SG-20261216-01).
const CATEGORY_SAVE_MESSAGES = {
  '23505': CATEGORY_MESSAGES['23505'],
  '23503': 'That main category no longer exists. Choose another one and save again.',
  HC001: 'The category you chose is a subcategory itself, so nothing can go inside it. Choose a main category.',
  HC002:
    'This category has subcategories of its own, so it cannot go inside another category. Move its subcategories out first.',
};

const PRODUCT_MESSAGES = {
  '23505': 'Another piece of equipment already uses that web address. Change it and save again.',
  '23503': 'That category no longer exists. Choose another one and save again.',
};

// Deleting several categories at once: one of them has had equipment added since the check.
const BULK_MESSAGES = {
  '23503':
    'One of the categories has had equipment or a subcategory added since you checked. Nothing was deleted. Press "Delete selected" again to see which.',
};

const IMPORT_MESSAGES = {
  '23503': 'A category in the file was deleted while you were importing. Nothing was saved. Import the file again.',
  '23505': 'Two rows ended up with the same web address. Nothing was saved. Import the file again.',
  '23514': 'One of the values is too long or in the wrong format. Nothing was saved. Import the file again.',
  HC001: 'A main category in the file became a subcategory while you were importing. Nothing was saved. Import the file again.',
  HC002: 'A category in the file was given subcategories while you were importing. Nothing was saved. Import the file again.',
};

// Filled in by start(); startAdmin() calls it once an editor is signed in, and
// when a menu link or Back opens a view on this page.
let route: (hash: string) => Promise<void> = async () => {};

// Views: "list" (equipment), "categories", "product" and "category" (editors),
// "sheets" (import and export) and "import" (the check before an import saves).
const admin = startAdmin({
  editorViews: ['list', 'categories', 'category', 'product', 'sheets', 'import'],
  route: (_admin, hash) => route(hash),
  nav: {
    list: 'equipment',
    product: 'equipment',
    categories: 'categories',
    category: 'categories',
    sheets: 'import',
    import: 'import',
  },
  hashes: { list: '', categories: '#categories', sheets: '#import-export', import: '#import-export' },
});

if (admin) start(admin);

function start(admin: Admin): void {
  const { scope, q, notify, run, supabase } = admin;
  const dirty = admin.dirty;

  // ---------- elements ----------

  const productsEl = q<HTMLUListElement>('[data-products]');
  const productsEmptyEl = q('[data-products-empty]');
  const categoriesEl = q<HTMLUListElement>('[data-categories]');
  const categoriesEmptyEl = q('[data-categories-empty]');
  const filterSelect = q<HTMLSelectElement>('#filter-category');
  const moveSelect = q<HTMLSelectElement>('[data-bulk-move-to]');
  const statusSelect = q<HTMLSelectElement>('#filter-status');

  const categoryForm = q<HTMLFormElement>('[data-form="category"]');
  const categoryStateEl = q('[data-category-state]');
  const categoryLink = q<HTMLAnchorElement>('[data-category-link]');
  const categoryPreview = q<HTMLImageElement>('[data-category-preview]');
  const categoryFile = q<HTMLInputElement>('[data-file="category"]');
  const categoryRemoveImage = q<HTMLButtonElement>('[data-action="category-remove-image"]');
  const categoryPublish = q<HTMLButtonElement>('[data-action="category-publish"]');
  const categoryDraft = q<HTMLButtonElement>('[data-action="category-draft"]');
  const categoryUnpublish = q<HTMLButtonElement>('[data-action="category-unpublish"]');
  const categoryDelete = q<HTMLButtonElement>('[data-action="category-delete"]');
  const categoryParent = q<HTMLSelectElement>('#category-parent');
  const categoryParentHint = q('[data-category-parent-hint]');

  const productForm = q<HTMLFormElement>('[data-form="product"]');
  const productStateEl = q('[data-product-state]');
  const productLink = q<HTMLAnchorElement>('[data-product-link]');
  const productHiddenNote = q('[data-product-hidden-note]');
  const productCategory = q<HTMLSelectElement>('#product-category');
  const productPublish = q<HTMLButtonElement>('[data-action="product-publish"]');
  const productDraft = q<HTMLButtonElement>('[data-action="product-draft"]');
  const productUnpublish = q<HTMLButtonElement>('[data-action="product-unpublish"]');
  const productDelete = q<HTMLButtonElement>('[data-action="product-delete"]');
  const specsEl = q<HTMLUListElement>('[data-specs]');
  const photosEl = q<HTMLUListElement>('[data-photos]');
  const photosEmptyEl = q('[data-photos-empty]');
  const photosFile = q<HTMLInputElement>('[data-file="photos"]');
  const specTemplate = q<HTMLTemplateElement>('[data-spec-template]');
  const photoTemplate = q<HTMLTemplateElement>('[data-photo-template]');
  const datasheetEl = q('[data-datasheet]');
  const datasheetEmpty = q('[data-datasheet-empty]');
  const datasheetLink = q<HTMLAnchorElement>('[data-datasheet-link]');
  const datasheetMeta = q('[data-datasheet-meta]');
  const datasheetFile = q<HTMLInputElement>('[data-file="datasheet"]');
  const datasheetAdd = q<HTMLButtonElement>('[data-action="add-datasheet"]');
  const datasheetRemove = q<HTMLButtonElement>('[data-action="remove-datasheet"]');

  const categoryField = <T extends HTMLInputElement | HTMLTextAreaElement>(name: string) =>
    categoryForm.elements.namedItem(name) as T;
  const productField = <T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(name: string) =>
    productForm.elements.namedItem(name) as T;

  // ---------- state ----------

  let categories: CategoryRow[] = [];
  let products: ProductListRow[] = [];
  let currentCategory: CategoryRow | null = null;
  let currentProduct: ProductRow | null = null;
  let categoryImage: string | null = null;
  let specs: Spec[] = [];
  let photos: Photo[] = [];
  // The PDF technical sheet shown in the form. Saved only when the equipment is saved.
  let datasheet: Datasheet | null = null;
  // A PDF uploaded in this visit to the form but not saved yet, so it can be tidied away.
  let unsavedUpload: string | null = null;
  let filling = false;
  let slugTouched = false;
  let description: RichText | null = null;
  let armedTimer: number | undefined;

  // Which list the editors go back to: equipment or categories.
  type Section = 'list' | 'categories';
  let section: Section = 'list';

  // Ticked rows on the list, for publishing or unpublishing several at once.
  type BulkKind = 'products' | 'categories';
  const selected: Record<BulkKind, Set<string>> = { products: new Set(), categories: new Set() };

  const markDirty = () => {
    if (!filling) dirty.value = true;
  };

  // ---------- small helpers ----------

  const text = (value: string | null | undefined) => (value ?? '').trim();
  const orNull = (value: string) => (value.trim() ? value.trim() : null);

  function wholeNumber(input: HTMLInputElement): number {
    const n = Math.round(Number(input.value));
    return Number.isFinite(n) ? Math.min(9999, Math.max(0, n)) : 0;
  }

  function badge(status: Status | 'hidden', label?: string): HTMLSpanElement {
    const el = document.createElement('span');
    el.className = 'admin__badge';
    el.dataset.status = status;
    el.textContent = label ?? (status === 'published' ? 'Published' : 'Draft');
    return el;
  }

  function listItem(
    title: string,
    sub: string,
    status: HTMLElement,
    updated: string | null,
    onEdit: () => void,
    pick?: { kind: BulkKind; id: string },
    onDelete?: (button: HTMLButtonElement) => void,
  ) {
    const item = document.createElement('li');
    if (pick) {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'admin__pick';
      box.checked = selected[pick.kind].has(pick.id);
      box.setAttribute('aria-label', `Select ${title}`);
      box.addEventListener('change', () => {
        if (box.checked) selected[pick.kind].add(pick.id);
        else selected[pick.kind].delete(pick.id);
        refreshBulk(pick.kind);
      });
      item.append(box);
    }
    const name = document.createElement('strong');
    name.textContent = title;
    if (sub) {
      const subEl = document.createElement('span');
      subEl.className = 'admin__sub';
      subEl.textContent = sub;
      name.append(subEl);
    }
    const when = document.createElement('span');
    when.className = 'small muted';
    when.textContent = updated ? `Updated ${formatDateTime(updated)}` : '';
    const actions = document.createElement('span');
    actions.className = 'btn-row';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'btn btn--ghost btn--small';
    edit.textContent = 'Edit';
    edit.addEventListener('click', onEdit);
    actions.append(edit);
    if (onDelete) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn--ghost btn--small admin__row-delete';
      remove.dataset.name = title;
      remove.dataset.action = 'row-delete';
      disarmButton(remove);
      remove.addEventListener('click', () => onDelete(remove));
      actions.append(remove);
    }
    item.append(name, status, when, actions);
    return item;
  }

  // ---------- Delete on a row of the list ----------
  // The first press turns the button into a red Confirm, the same width so the
  // row does not shift, and the message bar names what Confirm deletes. It goes
  // back to Delete after 5 seconds. Only one row is asked at a time.

  const statusEl = scope.querySelector<HTMLElement>('p[data-status]')!;
  const CONFIRM_PROMPT = 'Press Confirm to delete';
  let armedRow: HTMLButtonElement | null = null;
  let armedRowTimer: number | undefined;

  function disarmButton(button: HTMLButtonElement): void {
    button.textContent = 'Delete';
    button.setAttribute('aria-label', `Delete ${button.dataset.name}`);
    delete button.dataset.armed;
  }

  function disarmRow(): void {
    window.clearTimeout(armedRowTimer);
    if (armedRow) disarmButton(armedRow);
    armedRow = null;
    // The prompt no longer applies; any other message stays.
    if (statusEl.textContent?.startsWith(CONFIRM_PROMPT)) statusEl.hidden = true;
  }

  /** True on the second press of the same row's Delete. */
  function armRow(button: HTMLButtonElement): boolean {
    if (armedRow === button) {
      disarmRow();
      return true;
    }
    disarmRow();
    armedRow = button;
    button.dataset.armed = 'yes';
    button.textContent = 'Confirm';
    button.setAttribute('aria-label', `Confirm: delete ${button.dataset.name} for good`);
    notify(`${CONFIRM_PROMPT} "${button.dataset.name}" for good. It cannot be undone.`);
    armedRowTimer = window.setTimeout(disarmRow, 5000);
    return false;
  }

  /** After a row goes, put keyboard focus on the row now in its place, or the add button. */
  function focusAfterDelete(list: HTMLUListElement, index: number, fallback: string): void {
    const rows = list.querySelectorAll<HTMLLIElement>(':scope > li');
    const row = rows[Math.min(index, rows.length - 1)];
    const target = row?.querySelector<HTMLButtonElement>('.btn-row .btn') ?? q<HTMLButtonElement>(fallback);
    target.focus();
  }

  function rowIndex(button: HTMLButtonElement): number {
    const row = button.closest('li');
    return row ? [...row.parentElement!.children].indexOf(row) : 0;
  }

  async function deleteProductRow(product: ProductListRow, index: number): Promise<void> {
    // Returning the deleted row gives its PDF, and shows whether it was still there.
    const { data, error } = await supabase
      .from('hire_products')
      .delete()
      .eq('id', product.id)
      .select('id, datasheet_path');
    if (error) throw error;
    const gone = (data ?? []) as { id: string; datasheet_path: string | null }[];
    void removeDatasheetFiles(gone.map((r) => r.datasheet_path));
    selected.products.delete(product.id);
    await loadList('list');
    focusAfterDelete(productsEl, index, '[data-action="new-product"]');
    notify(gone.length ? `Deleted "${product.title}".` : `"${product.title}" had already been deleted.`);
  }

  async function deleteCategoryRow(category: CategoryRow, index: number): Promise<void> {
    const { data, error } = await supabase.from('hire_categories').delete().eq('id', category.id).select('id');
    if (error) throw error;
    selected.categories.delete(category.id);
    await loadList('categories');
    focusAfterDelete(categoriesEl, index, '[data-action="new-category"]');
    notify(
      (data ?? []).length
        ? `Deleted the "${category.name}" category.`
        : `The "${category.name}" category had already been deleted.`,
    );
  }

  const categoryById = (id: string) => categories.find((c) => c.id === id) ?? null;

  // ---------- main categories and subcategories ----------
  // Two levels: a main category (Plant Hire) holds subcategories (Diggers), and
  // equipment goes in the subcategories. A category on its own holds equipment too.

  const subcategoriesOf = (id: string) => categories.filter((c) => c.parent_id === id);
  const parentOf = (category: CategoryRow | null) => (category?.parent_id ? categoryById(category.parent_id) : null);

  /** The draft that keeps a category off the website: itself, its main category, or null when it is on. */
  function draftAbove(category: CategoryRow | null): CategoryRow | null {
    if (!category) return null;
    if (category.status !== 'published') return category;
    const parent = parentOf(category);
    return parent && parent.status !== 'published' ? parent : null;
  }

  const isLive = (category: CategoryRow | null) => Boolean(category) && !draftAbove(category);

  /** Main categories in their order, each followed by its subcategories. */
  function inTreeOrder(rows: CategoryRow[]): CategoryRow[] {
    const ids = new Set(rows.map((r) => r.id));
    const main = rows.filter((c) => !c.parent_id || !ids.has(c.parent_id));
    return main.flatMap((m) => [m, ...rows.filter((c) => c.parent_id === m.id)]);
  }

  const withDraft = (category: CategoryRow, label = category.name) =>
    category.status === 'draft' ? `${label} (draft)` : label;

  /**
   * The categories equipment can go in, as the options of a select. Equipment goes
   * in a subcategory, or in a category that has none: a main category with
   * subcategories is a heading. `selected` keeps such a main category choosable for
   * equipment that was saved in it before it had subcategories.
   */
  function categoryChoices(selected = ''): (HTMLOptionElement | HTMLOptGroupElement)[] {
    const choice = (category: CategoryRow, label?: string) => {
      const option = document.createElement('option');
      option.value = category.id;
      option.textContent = withDraft(category, label);
      return option;
    };
    return categories
      .filter((c) => !parentOf(c))
      .map((main) => {
        const subs = subcategoriesOf(main.id);
        if (!subs.length) return choice(main);
        const group = document.createElement('optgroup');
        group.label = withDraft(main);
        if (selected === main.id) group.append(choice(main, `${main.name} (not in a subcategory)`));
        group.append(...subs.map((sub) => choice(sub)));
        return group;
      });
  }

  /** "Plant Hire \u203a Diggers" for a subcategory, the name alone for any other category. */
  const fullName = (category: CategoryRow) => [parentOf(category)?.name, category.name].filter(Boolean).join(' \u203a ');

  /** Why a category cannot be deleted yet, in the editor's words. */
  function stillHas(name: string, equipment: number, subs: number): string {
    if (!subs) {
      return (
        `"${name}" still has ${plural(equipment, 'piece', 'pieces')} of equipment in it. ` +
        'Move that equipment to another category, or delete it, then delete the category.'
      );
    }
    if (!equipment) {
      return (
        `"${name}" still has ${plural(subs, 'subcategory', 'subcategories')} in it. ` +
        `Move ${subs === 1 ? 'it' : 'them'} to another main category, or delete ${subs === 1 ? 'it' : 'them'}, then delete this one.`
      );
    }
    return (
      `"${name}" still has ${plural(subs, 'subcategory', 'subcategories')} and ` +
      `${plural(equipment, 'piece', 'pieces')} of equipment in it. Move or delete those first, then delete the category.`
    );
  }

  function arm(button: HTMLButtonElement, label: string, reset: () => void): boolean {
    if (button.dataset.armed === 'yes') {
      window.clearTimeout(armedTimer);
      return true;
    }
    button.dataset.armed = 'yes';
    button.textContent = label;
    window.clearTimeout(armedTimer);
    armedTimer = window.setTimeout(reset, 5000);
    return false;
  }

  function leaveEditor(): boolean {
    if (dirty.value && !window.confirm('You have unsaved changes. Leave without saving?')) return false;
    dirty.value = false;
    return true;
  }

  // ---------- list ----------

  async function fetchCategories(): Promise<void> {
    const { data, error } = await supabase
      .from('hire_categories')
      .select(CATEGORY_COLUMNS)
      .order('sort_order')
      .order('name');
    if (error) throw error;
    categories = inTreeOrder((data ?? []) as CategoryRow[]);
  }

  /** Reads everything again and shows a list: the one last used, unless told which. */
  async function loadList(view: Section = section): Promise<void> {
    const [{ data, error }] = await Promise.all([
      supabase.from('hire_products').select(PRODUCT_LIST_COLUMNS).order('sort_order').order('title'),
      fetchCategories(),
    ]);
    if (error) throw error;
    products = (data ?? []) as ProductListRow[];
    currentCategory = null;
    currentProduct = null;
    renderFilter();
    renderProducts();
    renderCategories();
    section = view;
    admin.show(view);
  }

  route = async (hash: string): Promise<void> => {
    // /admin#product=<id> opens that equipment, for example from an enquiry.
    const product = hash.match(/^#product=([0-9a-f-]{36})$/i);
    if (product) {
      await loadList('list');
      await openProduct(product[1]);
      return;
    }
    if (hash === '#import-export') {
      plan = null;
      admin.show('sheets');
      return;
    }
    await loadList(hash === '#categories' ? 'categories' : 'list');
  };

  function renderFilter(): void {
    const selected = filterSelect.value;
    const all = document.createElement('option');
    all.value = '';
    all.textContent = 'All categories';
    filterSelect.replaceChildren(
      all,
      ...categories.map((category) => {
        const option = document.createElement('option');
        option.value = category.id;
        // Subcategories sit under their main category, set in a little.
        option.textContent = (category.parent_id ? '\u00a0\u00a0\u00a0' : '') + withDraft(category);
        return option;
      }),
    );
    filterSelect.value = categoryById(selected) ? selected : '';

    // Where ticked equipment can be moved to: the same choices as in the equipment editor.
    const target = moveSelect.value;
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'Choose a category';
    moveSelect.replaceChildren(none, ...categoryChoices());
    moveSelect.value = target;
    if (moveSelect.selectedIndex < 0) moveSelect.value = '';
  }

  /** The equipment the list shows, with the filters applied. */
  function shownProducts(): ProductListRow[] {
    const order = new Map(categories.map((c, i) => [c.id, i]));
    return products
      // A main category shows everything in its subcategories too.
      .filter(
        (p) =>
          !filterSelect.value ||
          p.category_id === filterSelect.value ||
          categoryById(p.category_id)?.parent_id === filterSelect.value,
      )
      .filter((p) => !statusSelect.value || p.status === statusSelect.value)
      .sort(
        (a, b) =>
          (order.get(a.category_id) ?? 0) - (order.get(b.category_id) ?? 0) ||
          a.sort_order - b.sort_order ||
          a.title.localeCompare(b.title),
      );
  }

  function renderProducts(): void {
    const shown = shownProducts();
    // Only what is on screen stays ticked, so nothing hidden by a filter is changed by surprise.
    const visible = new Set(shown.map((p) => p.id));
    for (const id of selected.products) if (!visible.has(id)) selected.products.delete(id);
    disarmRow();
    productsEmptyEl.hidden = shown.length > 0;
    productsEl.replaceChildren(
      ...shown.map((product) => {
        const category = categoryById(product.category_id);
        const sub = [
          [parentOf(category)?.name, category?.name].filter(Boolean).join(' \u203a '),
          [product.make, product.model].filter(Boolean).join(' '),
          product.featured ? 'On the home page' : '',
        ]
          .filter(Boolean)
          .join(' · ');
        const hidden = product.status === 'published' && !isLive(category);
        const above = draftAbove(category);
        return listItem(
          product.title,
          sub,
          hidden
            ? badge('hidden', above && above !== category ? 'Hidden: main category is a draft' : 'Hidden: category is a draft')
            : badge(product.status),
          product.updated_at,
          () => void run(() => openProduct(product.id)),
          { kind: 'products', id: product.id },
          (button) => {
            if (!armRow(button)) return;
            void run(() => deleteProductRow(product, rowIndex(button)), PRODUCT_MESSAGES);
          },
        );
      }),
    );
    refreshBulk('products');
  }

  function renderCategories(): void {
    const known = new Set(categories.map((c) => c.id));
    for (const id of selected.categories) if (!known.has(id)) selected.categories.delete(id);
    disarmRow();
    categoriesEmptyEl.hidden = categories.length > 0;
    categoriesEl.replaceChildren(
      ...categories.map((category) => {
        const count = products.filter((p) => p.category_id === category.id).length;
        const subs = subcategoriesOf(category.id).length;
        const equipment = count === 1 ? '1 piece of equipment' : `${count} pieces of equipment`;
        const holds = subs
          ? [plural(subs, 'subcategory', 'subcategories'), count ? `${equipment} of its own` : ''].filter(Boolean).join(' \u00b7 ')
          : equipment;
        // Published, but its main category is a draft: not on the website.
        const held = category.status === 'published' && !isLive(category);
        const item = listItem(
          category.name,
          holds,
          held ? badge('hidden', 'Hidden: main category is a draft') : badge(category.status),
          category.updated_at,
          () => void run(() => openCategory(category.id), CATEGORY_MESSAGES),
          { kind: 'categories', id: category.id },
          (button) => {
            // The database refuses to delete a category with equipment or subcategories in it; say so before asking twice.
            if (count > 0 || subs > 0) {
              disarmRow();
              notify(stillHas(category.name, count, subs), 'error');
              return;
            }
            if (!armRow(button)) return;
            void run(() => deleteCategoryRow(category, rowIndex(button)), CATEGORY_MESSAGES);
          },
        );
        if (category.parent_id) item.classList.add('admin__row--sub');
        return item;
      }),
    );
    refreshBulk('categories');
  }

  // ---------- several at once: publish or back to draft ----------
  // Ticks pick the rows; a check in the page says what will happen; then one
  // request changes the status of them all. Nothing else about them changes.

  const WORDS: Record<BulkKind, { one: string; many: string; table: string }> = {
    products: { one: 'piece of equipment', many: 'pieces of equipment', table: 'hire_products' },
    categories: { one: 'category', many: 'categories', table: 'hire_categories' },
  };
  type BulkChange = Status | 'delete' | 'move';
  let pendingBulk: { kind: BulkKind; change: BulkChange; ids: string[]; moveTo?: string } | null = null;

  const bulkBar = (kind: BulkKind) => q(`[data-bulk="${kind}"]`);
  const bulkConfirm = (kind: BulkKind) => q(`[data-bulk-confirm="${kind}"]`);
  const draftsShown = (kind: BulkKind) =>
    kind === 'products'
      ? shownProducts().filter((p) => p.status === 'draft')
      : categories.filter((c) => c.status === 'draft');

  /** "A, B and C", or the first five "and 3 more". */
  function names(list: string[]): string {
    const quoted = list.map((n) => `"${n}"`);
    if (quoted.length > 5) return `${quoted.slice(0, 5).join(', ')} and ${quoted.length - 5} more`;
    return quoted.length > 1 ? `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}` : (quoted[0] ?? '');
  }

  function refreshBulk(kind: BulkKind): void {
    const bar = bulkBar(kind);
    const count = selected[kind].size;
    const empty = kind === 'products' ? shownProducts().length === 0 : categories.length === 0;
    bar.hidden = empty;
    bar.querySelector('[data-bulk-count]')!.textContent = count
      ? `${count} selected`
      : kind === 'products'
        ? 'Tick several to publish them, put them back to draft, move them to another category or delete them in one go.'
        : 'Tick several to publish them, put them back to draft or delete them in one go.';
    bar.querySelectorAll<HTMLButtonElement>('[data-bulk-action]').forEach((button) => {
      const action = button.dataset.bulkAction;
      if (action === 'drafts') button.disabled = draftsShown(kind).length === 0;
      // Moving needs somewhere to move to as well as something ticked.
      else if (action === 'move') button.disabled = count === 0 || !moveSelect.value;
      else button.disabled = count === 0;
    });
    // A check made for a different set of ticks, or already carried out, no longer applies.
    closeBulk(kind);
  }

  function closeBulk(kind: BulkKind): void {
    if (pendingBulk?.kind === kind) pendingBulk = null;
    const panel = bulkConfirm(kind);
    panel.hidden = true;
    // Empty it too, so an old check never shows while a new one is being worked out.
    panel.querySelector('[data-confirm-text]')!.textContent = '';
    panel.querySelector('[data-confirm-notes]')!.replaceChildren();
  }

  function redraw(kind: BulkKind): void {
    if (kind === 'products') renderProducts();
    else renderCategories();
  }

  async function prepareBulk(kind: BulkKind, status: Status): Promise<void> {
    const ids = [...selected[kind]];
    if (!ids.length) return;
    closeBulk(kind);
    const words = WORDS[kind];
    const notes: string[] = [];
    let go: { id: string; name: string; category_id?: string }[] = [];
    let question: string;

    // Read them fresh: someone may have changed one since the list loaded.
    await fetchCategories();
    // For categories: the equipment in them and in their subcategories.
    const within = kind === 'products' ? ids : [...ids, ...categories.filter((c) => c.parent_id && ids.includes(c.parent_id)).map((c) => c.id)];
    const { data, error } = await supabase
      .from('hire_products')
      .select(kind === 'products' ? 'id, title, summary, status, category_id' : 'id, status, category_id')
      .in(kind === 'products' ? 'id' : 'category_id', within)
      .limit(2000);
    if (error) throw error;
    const related = (data ?? []) as unknown as { id: string; title?: string; summary?: string | null; status: Status; category_id: string }[];
    const rows: { id: string; name: string; summary: string | null; status: Status; category_id?: string }[] =
      kind === 'products'
        ? related.map((r) => ({ id: r.id, name: r.title ?? '', summary: r.summary ?? null, status: r.status, category_id: r.category_id }))
        : categories
            .filter((c) => selected.categories.has(c.id))
            .map((c) => ({ id: c.id, name: c.name, summary: c.summary, status: c.status }));

    const missing = ids.length - rows.length;
    if (missing > 0) notes.push(`${plural(missing, 'item has', 'items have')} been deleted since the list loaded and will be left out.`);

    // For categories: what is on the website now, and what will be once `go` has changed.
    const changing = () => new Set(go.map((r) => r.id));
    const statusAfter = (c: CategoryRow, ids: Set<string>): Status => (ids.has(c.id) ? status : c.status);
    const liveAfter = (c: CategoryRow | null, ids: Set<string>): boolean => {
      if (!c || statusAfter(c, ids) !== 'published') return false;
      const parent = parentOf(c);
      return !parent || statusAfter(parent, ids) === 'published';
    };
    const subsInside = (ids: Set<string>) =>
      categories.filter((c) => c.parent_id && ids.has(c.parent_id) && !ids.has(c.id) && c.status === 'published').length;

    if (status === 'published') {
      const already = rows.filter((r) => r.status === 'published');
      const noSummary = rows.filter((r) => r.status !== 'published' && !r.summary?.trim());
      go = rows.filter((r) => r.status !== 'published' && r.summary?.trim());
      if (noSummary.length) {
        notes.push(
          `Left out because ${noSummary.length === 1 ? 'it has' : 'they have'} no summary yet: ${names(noSummary.map((r) => r.name))}. ` +
            'Google shows the summary, so add one in the editor first.',
        );
      }
      if (already.length) notes.push(`Already published: ${names(already.map((r) => r.name))}.`);
      if (kind === 'products') {
        const hidden = go.filter((r) => !isLive(categoryById(r.category_id!)));
        if (hidden.length) {
          notes.push(
            `Not on the website until their category is published: ` +
              `${names(hidden.map((r) => `${r.name}" in "${draftAbove(categoryById(r.category_id!))?.name ?? 'a deleted category'}`))}.`,
          );
        }
      } else {
        const goIds = changing();
        // A subcategory stays off the website while its main category is a draft.
        const held = go.filter((r) => {
          const parent = parentOf(categoryById(r.id));
          return parent && statusAfter(parent, goIds) !== 'published';
        });
        if (held.length) {
          notes.push(
            `Not on the website until their main category is published: ` +
              `${names(held.map((r) => `${r.name}" in "${parentOf(categoryById(r.id))?.name ?? ''}`))}.`,
          );
        }
        const subs = subsInside(goIds);
        if (subs) {
          notes.push(`${plural(subs, 'published subcategory', 'published subcategories')} in ${go.length === 1 ? 'it' : 'them'} will appear too.`);
        }
        const appear = related.filter((p) => {
          const c = categoryById(p.category_id);
          return p.status === 'published' && !isLive(c) && liveAfter(c, goIds);
        }).length;
        if (appear) {
          notes.push(`${plural(appear, 'published piece', 'published pieces')} of equipment in ${go.length === 1 ? 'it' : 'them'} will appear too.`);
        }
      }
      question = go.length
        ? `Publish ${plural(go.length, words.one, words.many)}? ${go.length === 1 ? 'It' : 'They'} can take up to a minute to appear on the website.`
        : `None of the selected ${words.many} can be published.`;
    } else {
      const already = rows.filter((r) => r.status === 'draft');
      go = rows.filter((r) => r.status === 'published');
      if (already.length) notes.push(`Already drafts: ${names(already.map((r) => r.name))}.`);
      if (kind === 'categories') {
        const goIds = changing();
        const subs = subsInside(goIds);
        if (subs) {
          notes.push(
            `The ${plural(subs, 'published subcategory', 'published subcategories')} in ${go.length === 1 ? 'it' : 'them'} will leave the website too.`,
          );
        }
        const leave = related.filter((p) => {
          const c = categoryById(p.category_id);
          return p.status === 'published' && isLive(c) && !liveAfter(c, goIds);
        }).length;
        if (leave) {
          notes.push(
            `The ${plural(leave, 'published piece', 'published pieces')} of equipment in ${go.length === 1 ? 'it' : 'them'} ` +
              `will leave the website too, until the ${go.length === 1 ? 'category is' : 'categories are'} published again.`,
          );
        }
      }
      question = go.length
        ? `Put ${plural(go.length, words.one, words.many)} back to draft? ${go.length === 1 ? 'It leaves' : 'They leave'} the website within a minute.`
        : `All the selected ${words.many} are drafts already.`;
    }

    pendingBulk = { kind, change: status, ids: go.map((r) => r.id) };
    showConfirm(kind, question, notes, go.length, status === 'published' ? `Publish ${go.length}` : `Put ${go.length} back to draft`);
  }

  /** Fills in and opens the check under the bar. Go is offered only when something will change. */
  function showConfirm(kind: BulkKind, question: string, notes: string[], count: number, goLabel: string, danger = false): void {
    const panel = bulkConfirm(kind);
    const text = panel.querySelector<HTMLElement>('[data-confirm-text]')!;
    text.textContent = question;
    panel.querySelector('[data-confirm-notes]')!.replaceChildren(
      ...notes.map((note) => {
        const item = document.createElement('li');
        item.textContent = note;
        return item;
      }),
    );
    const goButton = panel.querySelector<HTMLButtonElement>('[data-confirm-go]')!;
    goButton.hidden = !count;
    goButton.textContent = goLabel;
    goButton.classList.toggle('btn--danger', danger);
    panel.querySelector<HTMLButtonElement>('[data-confirm-cancel]')!.textContent = count ? 'Cancel' : 'Close';
    panel.hidden = false;
    text.focus();
  }

  async function prepareBulkDelete(kind: BulkKind): Promise<void> {
    const ids = [...selected[kind]];
    if (!ids.length) return;
    closeBulk(kind);
    const words = WORDS[kind];
    const notes: string[] = [];
    let found: number;
    let go: { id: string; name: string; live: boolean }[];
    let sheets = 0;

    // Read them fresh: someone may have changed or deleted one since the list loaded.
    await fetchCategories();
    if (kind === 'products') {
      const { data, error } = await supabase
        .from('hire_products')
        .select('id, title, status, category_id, datasheet_path')
        .in('id', ids)
        .limit(2000);
      if (error) throw error;
      const rows = (data ?? []) as { id: string; title: string; status: Status; category_id: string; datasheet_path: string | null }[];
      found = rows.length;
      sheets = rows.filter((r) => r.datasheet_path).length;
      // Named in the order they are on screen.
      const position = new Map(shownProducts().map((p, i) => [p.id, i]));
      go = rows
        .map((r) => ({
          id: r.id,
          name: r.title,
          live: r.status === 'published' && isLive(categoryById(r.category_id)),
        }))
        .sort((a, b) => (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity));
    } else {
      const { data, error } = await supabase.from('hire_products').select('category_id').in('category_id', ids).limit(2000);
      if (error) throw error;
      const inUse = new Set(((data ?? []) as { category_id: string }[]).map((r) => r.category_id));
      const rows = categories.filter((c) => selected.categories.has(c.id));
      found = rows.length;
      const blocked = rows.filter((c) => inUse.has(c.id));
      const empty = rows.filter((c) => !inUse.has(c.id));
      // A main category can only go when every subcategory in it is going too.
      const going = new Set(empty.map((c) => c.id));
      const parents = empty.filter((c) => subcategoriesOf(c.id).some((s) => !going.has(s.id)));
      go = empty.filter((c) => !parents.includes(c)).map((c) => ({ id: c.id, name: c.name, live: isLive(c) }));
      if (blocked.length) {
        notes.push(
          `Left out because ${blocked.length === 1 ? 'it still has' : 'they still have'} equipment in ${blocked.length === 1 ? 'it' : 'them'}: ` +
            `${names(blocked.map((c) => c.name))}. Move that equipment to another category, or delete it, first.`,
        );
      }
      if (parents.length) {
        notes.push(
          `Left out because ${parents.length === 1 ? 'it still has' : 'they still have'} subcategories that are staying: ` +
            `${names(parents.map((c) => c.name))}. Tick the subcategories too, or move them to another main category, first.`,
        );
      }
    }

    if (ids.length > found) {
      notes.push(`${plural(ids.length - found, 'item has', 'items have')} been deleted already and will be left out.`);
    }
    const live = go.filter((r) => r.live).length;
    if (live) {
      const who = live === go.length ? (live === 1 ? 'It is' : 'They are') : `${live} of them ${live === 1 ? 'is' : 'are'}`;
      notes.push(`${who} on the website now and will leave it within a minute.`);
    }
    if (sheets) notes.push(`${sheets === 1 ? 'The technical sheet PDF goes' : 'Their technical sheet PDFs go'} too.`);
    if (kind === 'products' && go.length) notes.push('Enquiries about them are kept, and their photos stay in the photo library.');

    pendingBulk = { kind, change: 'delete', ids: go.map((r) => r.id) };
    showConfirm(
      kind,
      go.length
        ? `Delete ${plural(go.length, words.one, words.many)} for good: ${names(go.map((r) => r.name))}? This cannot be undone.`
        : `None of the selected ${words.many} can be deleted.`,
      notes,
      go.length,
      `Delete ${go.length}`,
      true,
    );
  }

  /** Checks a move of the ticked equipment to the category chosen in the bar, and asks before doing it. */
  async function prepareBulkMove(): Promise<void> {
    const ids = [...selected.products];
    const targetId = moveSelect.value;
    if (!ids.length || !targetId) return;
    closeBulk('products');

    // Read everything fresh: someone may have changed a category or the equipment since the list loaded.
    await fetchCategories();
    const target = categoryById(targetId);
    if (!target) throw new Problem('That category has been deleted. Choose another one.');
    if (subcategoriesOf(target.id).length) {
      throw new Problem(`"${target.name}" has subcategories now, so equipment goes in one of them. Choose a subcategory.`);
    }
    const { data, error } = await supabase.from('hire_products').select('id, title, status, category_id').in('id', ids).limit(2000);
    if (error) throw error;
    const position = new Map(shownProducts().map((p, i) => [p.id, i]));
    const rows = ((data ?? []) as { id: string; title: string; status: Status; category_id: string }[]).sort(
      (a, b) => (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity),
    );
    const notes: string[] = [];
    const missing = ids.length - rows.length;
    if (missing > 0) notes.push(`${plural(missing, 'item has', 'items have')} been deleted since the list loaded and will be left out.`);

    const already = rows.filter((r) => r.category_id === target.id);
    const go = rows.filter((r) => r.category_id !== target.id);
    const where = fullName(target);
    if (already.length && go.length) notes.push(`Already there: ${names(already.map((r) => r.title))}.`);
    if (go.length) {
      // On the website now, and after the move? Only published equipment in published categories shows.
      const live = isLive(target);
      const published = go.filter((r) => r.status === 'published');
      const leave = published.filter((r) => isLive(categoryById(r.category_id)) && !live).length;
      const appear = published.filter((r) => !isLive(categoryById(r.category_id)) && live).length;
      if (leave) {
        notes.push(
          `${plural(leave, 'published piece', 'published pieces')} of equipment will leave the website until ` +
            `"${draftAbove(target)?.name ?? target.name}" is published: it is a draft.`,
        );
      }
      if (appear) notes.push(`${plural(appear, 'published piece', 'published pieces')} of equipment will appear on the website.`);
      notes.push(
        `${go.length === 1 ? 'Its web address changes' : 'Their web addresses change'} to /hire/${target.slug}/..., ` +
          'because the category is part of the address.',
      );
    }

    pendingBulk = { kind: 'products', change: 'move', ids: go.map((r) => r.id), moveTo: target.id };
    showConfirm(
      'products',
      go.length
        ? `Move ${plural(go.length, 'piece of equipment', 'pieces of equipment')} to "${where}": ${names(go.map((r) => r.title))}?`
        : `${rows.length === 1 ? 'The selected equipment is' : 'All the selected equipment is'} already in "${where}".`,
      notes,
      go.length,
      `Move ${go.length}`,
    );
  }

  async function applyBulkMove(ids: string[], targetId: string): Promise<void> {
    // One request: the database moves all of them or none.
    const { data, error } = await supabase.from('hire_products').update({ category_id: targetId }).in('id', ids).select('id');
    if (error?.code === '23503') {
      throw new Problem('That category was deleted while you were checking. Nothing was moved. Choose another category.');
    }
    if (error) throw error;
    const done = (data ?? []).length;
    pendingBulk = null;
    selected.products.clear();
    moveSelect.value = '';
    await loadList();
    const target = categoryById(targetId);
    const lost = ids.length - done;
    const extra = lost > 0 ? ` ${plural(lost, 'was', 'were')} not moved: ${lost === 1 ? 'it was' : 'they were'} deleted meanwhile.` : '';
    notify(`Moved ${plural(done, 'piece of equipment', 'pieces of equipment')} to "${target ? fullName(target) : 'the category'}".${extra}`);
  }

  async function applyBulk(kind: BulkKind): Promise<void> {
    if (pendingBulk?.kind !== kind || !pendingBulk.ids.length) return;
    const { change, ids } = pendingBulk;
    const words = WORDS[kind];
    if (change === 'delete') return applyBulkDelete(kind, ids);
    if (change === 'move') return applyBulkMove(ids, pendingBulk.moveTo!);
    const status = change;
    // One request: the database changes all of them or none.
    const { data, error } = await supabase.from(words.table).update({ status }).in('id', ids).select('id');
    if (error) throw error;
    const done = (data ?? []).length;
    pendingBulk = null;
    selected[kind].clear();
    await loadList();
    const lost = ids.length - done;
    const extra = lost > 0 ? ` ${plural(lost, 'was', 'were')} not changed: ${lost === 1 ? 'it was' : 'they were'} deleted meanwhile.` : '';
    if (status === 'published') {
      notify(`Published ${plural(done, words.one, words.many)}. ${done === 1 ? 'It' : 'They'} can take up to a minute to appear on the website.${extra}`);
    } else {
      notify(`Put ${plural(done, words.one, words.many)} back to draft. ${done === 1 ? 'It leaves' : 'They leave'} the website within a minute.${extra}`);
    }
  }

  async function applyBulkDelete(kind: BulkKind, ids: string[]): Promise<void> {
    const words = WORDS[kind];
    // One request: the database deletes all of them or none. A category that has
    // had equipment added since the check makes the whole request fail (23503).
    const { data, error } = await supabase
      .from(words.table)
      .delete()
      .in('id', ids)
      .select(kind === 'products' ? 'id, datasheet_path' : 'id');
    if (error) throw error;
    const gone = (data ?? []) as unknown as { id: string; datasheet_path?: string | null }[];
    if (kind === 'products') void removeDatasheetFiles(gone.map((r) => r.datasheet_path ?? null));
    pendingBulk = null;
    selected[kind].clear();
    await loadList();
    const lost = ids.length - gone.length;
    const extra = lost > 0 ? ` ${plural(lost, 'was', 'were')} already gone.` : '';
    notify(`Deleted ${plural(gone.length, words.one, words.many)}.${extra}`);
    if (kind === 'products') focusAfterDelete(productsEl, 0, '[data-action="new-product"]');
    else focusAfterDelete(categoriesEl, 0, '[data-action="new-category"]');
  }

  for (const kind of ['products', 'categories'] as BulkKind[]) {
    const bar = bulkBar(kind);
    const panel = bulkConfirm(kind);
    bar.querySelectorAll<HTMLButtonElement>('[data-bulk-action]').forEach((button) => {
      button.addEventListener('click', () => {
        const action = button.dataset.bulkAction;
        if (action === 'drafts') {
          for (const row of draftsShown(kind)) selected[kind].add(row.id);
          redraw(kind);
        } else if (action === 'clear') {
          selected[kind].clear();
          redraw(kind);
        } else if (action === 'delete') {
          void run(() => prepareBulkDelete(kind));
        } else if (action === 'move') {
          void run(() => prepareBulkMove());
        } else {
          void run(() => prepareBulk(kind, action === 'publish' ? 'published' : 'draft'));
        }
      });
    });
    panel.querySelector('[data-confirm-go]')!.addEventListener('click', () => void run(() => applyBulk(kind), BULK_MESSAGES));
    panel.querySelector('[data-confirm-cancel]')!.addEventListener('click', () => {
      closeBulk(kind);
      bar.querySelector<HTMLButtonElement>('[data-bulk-action="publish"]')!.focus();
    });
  }

  // Choosing where to move to switches the Move button on, and drops a check made for somewhere else.
  moveSelect.addEventListener('change', () => refreshBulk('products'));

  filterSelect.addEventListener('change', renderProducts);
  statusSelect.addEventListener('change', renderProducts);

  q('[data-action="new-product"]').addEventListener('click', () => void run(() => openProduct(null)));
  q('[data-action="new-category"]').addEventListener('click', () => void run(() => openCategory(null)));

  scope.querySelectorAll<HTMLButtonElement>('[data-action="back"]').forEach((button) => {
    button.addEventListener('click', () => {
      if (leaveEditor()) void run(() => loadList());
    });
  });

  // ---------- categories ----------

  function setCategoryImage(url: string | null): void {
    categoryImage = url;
    categoryPreview.hidden = !url;
    if (url) categoryPreview.src = url;
    else categoryPreview.removeAttribute('src');
    categoryRemoveImage.hidden = !url;
  }

  async function openCategory(id: string | null): Promise<void> {
    let row: CategoryRow | null = null;
    if (id) {
      const { data, error } = await supabase.from('hire_categories').select(CATEGORY_COLUMNS).eq('id', id).single();
      if (error) throw error;
      row = data as CategoryRow;
    }

    filling = true;
    currentCategory = row;
    slugTouched = Boolean(row);
    categoryField<HTMLInputElement>('name').value = row?.name ?? '';
    categoryField<HTMLInputElement>('slug').value = row?.slug ?? '';
    categoryField<HTMLTextAreaElement>('summary').value = row?.summary ?? '';
    categoryField<HTMLTextAreaElement>('intro').value = row?.intro ?? '';
    categoryField<HTMLInputElement>('sort_order').value = String(row?.sort_order ?? (categories.length + 1) * 10);
    categoryField<HTMLInputElement>('image_alt').value = row?.image_alt ?? '';
    categoryField<HTMLInputElement>('seo_title').value = row?.seo_title ?? '';
    categoryField<HTMLTextAreaElement>('seo_description').value = row?.seo_description ?? '';
    setCategoryImage(row?.image_url ?? null);
    renderParentOptions(row);
    filling = false;
    dirty.value = false;

    refreshCategoryState();
    section = 'categories';
    admin.show('category');
    categoryField<HTMLInputElement>('name').focus();
  }

  /** The "Main category" choice: every main category but this one. */
  function renderParentOptions(row: CategoryRow | null): void {
    const subs = row ? subcategoriesOf(row.id).length : 0;
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'None: this is a main category';
    categoryParent.replaceChildren(
      none,
      ...categories
        .filter((c) => !c.parent_id && c.id !== row?.id)
        .map((c) => {
          const option = document.createElement('option');
          option.value = c.id;
          option.textContent = withDraft(c);
          return option;
        }),
    );
    categoryParent.value = row?.parent_id ?? '';
    // Two levels only: a category that holds subcategories cannot become one.
    categoryParent.disabled = subs > 0;
    categoryParentHint.textContent = subs
      ? `This category has ${plural(subs, 'subcategory', 'subcategories')} in it, so it cannot go inside another one.`
      : 'Choose one to make this a subcategory, for example "Diggers" inside "Plant Hire".';
  }

  function refreshCategoryState(): void {
    const published = currentCategory?.status === 'published';
    categoryPublish.textContent = published ? 'Save changes' : 'Publish';
    categoryDraft.hidden = published;
    categoryUnpublish.hidden = !published;
    categoryDelete.hidden = !currentCategory;
    categoryDelete.textContent = 'Delete category';
    categoryDelete.dataset.armed = '';
    // Published under a draft main category: saved as published, but not on the website yet.
    const above = published ? draftAbove(currentCategory) : null;
    categoryLink.hidden = !published || Boolean(above);
    if (published && currentCategory) categoryLink.href = `/hire/${currentCategory.slug}`;

    if (!currentCategory) categoryStateEl.textContent = 'New category, not saved yet';
    else if (above) categoryStateEl.textContent = `Published, but hidden until "${above.name}" is published too`;
    else if (published) categoryStateEl.textContent = `Published, last saved ${formatDateTime(currentCategory.updated_at)}`;
    else categoryStateEl.textContent = `Draft, last saved ${formatDateTime(currentCategory.updated_at)}`;
  }

  categoryForm.addEventListener('submit', (event) => event.preventDefault());

  categoryForm.addEventListener('input', (event) => {
    if (filling) return;
    dirty.value = true;
    const target = event.target as HTMLInputElement;
    if (target.name === 'slug') slugTouched = true;
    if (target.name === 'name' && !slugTouched) {
      categoryField<HTMLInputElement>('slug').value = slugify(target.value, LIMIT.categorySlug);
    }
  });

  categoryField<HTMLInputElement>('slug').addEventListener('blur', (event) => {
    const input = event.currentTarget as HTMLInputElement;
    input.value = slugify(input.value, LIMIT.categorySlug);
  });

  q('[data-action="category-choose-image"]').addEventListener('click', () => categoryFile.click());

  categoryFile.addEventListener('change', () => {
    const file = categoryFile.files?.[0];
    categoryFile.value = '';
    if (!file) return;
    void run(async () => {
      notify('Uploading the picture.');
      setCategoryImage(await admin.uploadImage(BUCKET, file));
      dirty.value = true;
      notify('Picture added. Save the category to keep it.');
    });
  });

  categoryRemoveImage.addEventListener('click', () => {
    setCategoryImage(null);
    dirty.value = true;
  });

  async function saveCategory(status: Status): Promise<void> {
    const nameInput = categoryField<HTMLInputElement>('name');
    const slugInput = categoryField<HTMLInputElement>('slug');
    const summaryInput = categoryField<HTMLTextAreaElement>('summary');
    const name = text(nameInput.value);
    const slug = slugify(slugInput.value || name, LIMIT.categorySlug);

    if (!name) {
      nameInput.focus();
      throw new Problem('Give the category a name before saving.');
    }
    if (!slug) {
      slugInput.focus();
      throw new Problem('Add a web address for the category.');
    }
    if (status === 'published' && !text(summaryInput.value)) {
      summaryInput.focus();
      throw new Problem('Add a one-sentence summary before publishing. Google shows it in search results.');
    }

    const wasPublished = currentCategory?.status === 'published';
    const payload = {
      name,
      slug,
      summary: orNull(summaryInput.value),
      intro: orNull(categoryField<HTMLTextAreaElement>('intro').value),
      image_url: categoryImage,
      image_alt: orNull(categoryField<HTMLInputElement>('image_alt').value),
      sort_order: wholeNumber(categoryField<HTMLInputElement>('sort_order')),
      status,
      seo_title: orNull(categoryField<HTMLInputElement>('seo_title').value),
      seo_description: orNull(categoryField<HTMLTextAreaElement>('seo_description').value),
      parent_id: categoryParent.value || null,
    };

    const request = currentCategory
      ? supabase.from('hire_categories').update(payload).eq('id', currentCategory.id).select(CATEGORY_COLUMNS).single()
      : supabase.from('hire_categories').insert(payload).select(CATEGORY_COLUMNS).single();
    const { data, error } = await request;
    if (error) throw error;

    currentCategory = data as CategoryRow;
    categories = inTreeOrder([...categories.filter((c) => c.id !== currentCategory!.id), currentCategory]);
    slugInput.value = currentCategory.slug;
    slugTouched = true;
    dirty.value = false;
    refreshCategoryState();

    const above = status === 'published' ? draftAbove(currentCategory) : null;
    if (above) {
      notify(`Saved as published. It will appear on the website once "${above.name}", its main category, is published too.`);
    } else if (status === 'published' && !wasPublished) {
      notify('Published. The category and its published equipment can take up to a minute to appear on the website.');
    } else if (status === 'published') notify('Changes saved. They can take up to a minute to appear on the website.');
    else if (wasPublished) notify('Unpublished. The category and everything in it are no longer on the website.');
    else notify('Draft saved.');
  }

  categoryPublish.addEventListener('click', () => void run(() => saveCategory('published'), CATEGORY_SAVE_MESSAGES));
  categoryDraft.addEventListener('click', () => void run(() => saveCategory('draft'), CATEGORY_SAVE_MESSAGES));
  categoryUnpublish.addEventListener('click', () => void run(() => saveCategory('draft'), CATEGORY_SAVE_MESSAGES));

  categoryDelete.addEventListener('click', () => {
    if (!currentCategory) return;
    if (!arm(categoryDelete, 'Press again to delete for good', refreshCategoryState)) return;
    const id = currentCategory.id;
    void run(async () => {
      refreshCategoryState();
      const { error } = await supabase.from('hire_categories').delete().eq('id', id);
      if (error) throw error;
      dirty.value = false;
      await loadList();
      notify('Category deleted.');
    }, CATEGORY_MESSAGES);
  });

  // ---------- equipment ----------

  function renderCategoryOptions(selected: string): void {
    productCategory.replaceChildren(...categoryChoices(selected));
    productCategory.value = selected;
  }

  /** Where new equipment starts: the category the list is filtered to, when it can hold equipment. */
  function startingCategory(): string {
    const filtered = categoryById(filterSelect.value);
    const firstIn = (c: CategoryRow) => subcategoriesOf(c.id)[0] ?? c;
    return (filtered ? firstIn(filtered) : firstIn(categories[0]!)).id;
  }

  function renderSpecs(): void {
    specsEl.replaceChildren(
      ...specs.map((spec, index) => {
        const row = specTemplate.content.firstElementChild!.cloneNode(true) as HTMLLIElement;
        const label = row.querySelector<HTMLInputElement>('[data-spec="label"]')!;
        const value = row.querySelector<HTMLInputElement>('[data-spec="value"]')!;
        label.value = spec.label;
        value.value = spec.value;
        label.addEventListener('input', () => (specs[index]!.label = label.value));
        value.addEventListener('input', () => (specs[index]!.value = value.value));
        wireMoves(row, index, specs, renderSpecs);
        return row;
      }),
    );
  }

  function renderPhotos(): void {
    photosEmptyEl.hidden = photos.length > 0;
    photosEl.replaceChildren(
      ...photos.map((photo, index) => {
        const item = photoTemplate.content.firstElementChild!.cloneNode(true) as HTMLLIElement;
        item.querySelector('img')!.src = photo.url;
        item.querySelector<HTMLElement>('[data-photo-main]')!.hidden = index !== 0;
        const alt = item.querySelector<HTMLInputElement>('[data-photo-alt]')!;
        alt.value = photo.alt;
        alt.addEventListener('input', () => {
          photos[index]!.alt = alt.value;
          markDirty();
        });
        wireMoves(item, index, photos, renderPhotos);
        return item;
      }),
    );
  }

  function wireMoves<T>(row: HTMLElement, index: number, list: T[], render: () => void): void {
    row.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((button) => {
      const move = button.dataset.move;
      if (move === 'up') button.disabled = index === 0;
      if (move === 'down') button.disabled = index === list.length - 1;
      button.addEventListener('click', () => {
        if (move === 'remove') list.splice(index, 1);
        else {
          const to = move === 'up' ? index - 1 : index + 1;
          [list[index], list[to]] = [list[to]!, list[index]!];
        }
        markDirty();
        render();
      });
    });
  }

  q('[data-action="add-spec"]').addEventListener('click', () => {
    if (specs.length >= LIMIT.specs) {
      notify(`There is room for ${LIMIT.specs} specifications. Remove one to add another.`, 'error');
      return;
    }
    specs.push({ label: '', value: '' });
    renderSpecs();
    specsEl.querySelector<HTMLInputElement>('li:last-child [data-spec="label"]')?.focus();
  });

  q('[data-action="add-photos"]').addEventListener('click', () => {
    if (photos.length >= LIMIT.photos) {
      notify(`There is room for ${LIMIT.photos} photos. Remove one to add another.`, 'error');
      return;
    }
    photosFile.click();
  });

  photosFile.addEventListener('change', () => {
    const files = Array.from(photosFile.files ?? []);
    photosFile.value = '';
    if (!files.length) return;
    const room = LIMIT.photos - photos.length;
    const batch = files.slice(0, room);
    void run(async () => {
      // Every upload also goes into the shared library. A name already there gets " (2)".
      const taken = new Set((await fetchLibrary(admin)).map((row) => nameKey(row.file_name)));
      const renamed: string[] = [];
      const wrongType: string[] = [];
      let added = 0;
      for (const [i, file] of batch.entries()) {
        notify(batch.length > 1 ? `Uploading photo ${i + 1} of ${batch.length}.` : 'Uploading the photo.');
        const result = await addToLibrary(admin, file, taken, 'rename');
        if (!('added' in result)) {
          wrongType.push(result.name);
          continue;
        }
        if (result.added.file_name !== file.name) renamed.push(`"${result.added.file_name}"`);
        photos.push({ url: result.url, alt: '' });
        added += 1;
        renderPhotos();
        dirty.value = true;
      }
      const notFitted = files.length - batch.length;
      const parts = [added ? 'Photos added. Describe each one, then save to keep them.' : 'No photos added.'];
      if (renamed.length) parts.push(`Saved in the library as ${renamed.join(', ')} because the name was taken.`);
      if (wrongType.length) parts.push(`Left out ${wrongType.join(', ')}: use JPEG, PNG or WebP.`);
      if (notFitted > 0) parts.push(`${notFitted} more did not fit: there is room for ${LIMIT.photos} photos.`);
      notify(parts.join(' '), notFitted > 0 || wrongType.length ? 'error' : 'info');
    });
  });

  // ---------- technical sheet (PDF) ----------
  // Uploaded straight away to the hire-documents bucket, in a folder named after
  // the editor (SG-20261215-01), under a new name every time, so a file is never
  // overwritten. The equipment only points at it once it is saved. A replaced or
  // removed PDF is deleted from storage after the save; one uploaded and then
  // abandoned in the same visit is deleted straight away.

  function formatBytes(bytes: number): string {
    if (!bytes) return '';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`;
  }

  function datasheetUrl(path: string): string {
    return supabase.storage.from(DATASHEET_BUCKET).getPublicUrl(path).data.publicUrl;
  }

  function renderDatasheet(): void {
    datasheetEl.hidden = !datasheet;
    datasheetEmpty.hidden = Boolean(datasheet);
    datasheetRemove.hidden = !datasheet;
    datasheetAdd.textContent = datasheet ? 'Replace the PDF' : 'Upload a PDF';
    if (datasheet) {
      datasheetLink.href = datasheetUrl(datasheet.path);
      datasheetLink.textContent = datasheet.name;
      datasheetMeta.textContent = ['PDF', formatBytes(datasheet.size)].filter(Boolean).join(', ');
    } else {
      datasheetLink.removeAttribute('href');
      datasheetLink.textContent = '';
      datasheetMeta.textContent = '';
    }
  }

  async function removeDatasheetFile(path: string): Promise<void> {
    await removeDatasheetFiles([path]);
  }

  /** Tidies away PDFs no equipment points at any more: one request for several. */
  async function removeDatasheetFiles(paths: (string | null)[]): Promise<void> {
    const files = paths.filter((p): p is string => Boolean(p));
    if (!files.length) return;
    const { error } = await supabase.storage.from(DATASHEET_BUCKET).remove(files);
    // Not worth troubling the editor about: the files are unused either way.
    if (error) console.warn('An old technical sheet could not be removed from storage.', error.message);
  }

  async function discardUnsavedUpload(): Promise<void> {
    const path = unsavedUpload;
    unsavedUpload = null;
    if (path) await removeDatasheetFile(path);
  }

  datasheetAdd.addEventListener('click', () => datasheetFile.click());

  datasheetFile.addEventListener('change', () => {
    const file = datasheetFile.files?.[0];
    datasheetFile.value = '';
    if (!file) return;
    void run(async () => {
      const problem = await checkPdf(file);
      if (problem) throw new Problem(problem);
      const userId = admin.session()?.user.id;
      if (!userId) throw new Problem('Your sign-in has expired. Sign in again, then upload the PDF.');
      const path = `${userId}/${Date.now().toString(36)}-${pdfSlug(file.name)}.pdf`;
      const { error } = await supabase.storage.from(DATASHEET_BUCKET).upload(path, file, {
        contentType: 'application/pdf',
        cacheControl: '31536000',
        upsert: false,
      });
      if (error) throw error;
      await discardUnsavedUpload();
      unsavedUpload = path;
      datasheet = { path, name: pdfName(file.name), size: file.size };
      renderDatasheet();
      markDirty();
      notify(
        currentProduct?.status === 'published'
          ? 'PDF uploaded. Press Publish to put it on the website.'
          : 'PDF uploaded. Save to keep it.',
      );
    });
  });

  datasheetRemove.addEventListener('click', () => {
    if (!datasheet) return;
    void discardUnsavedUpload();
    datasheet = null;
    renderDatasheet();
    markDirty();
    notify('Technical sheet removed. Save to confirm.');
  });

  // ---------- choose from the shared library ----------

  const picker = q<HTMLDialogElement>('[data-picker]');
  const pickerGrid = q<HTMLUListElement>('[data-picker-grid]');
  const pickerEmpty = q('[data-picker-empty]');
  const pickerSearch = q<HTMLInputElement>('#picker-search');
  const pickerCount = q('[data-picker-count]');
  let pickable: MediaRow[] = [];
  const picked = new Set<string>();

  function renderPicker(): void {
    const term = nameKey(pickerSearch.value);
    const shown = pickable.filter((row) => !term || nameKey(row.file_name).includes(term));
    pickerEmpty.hidden = pickable.length > 0;
    pickerCount.textContent = picked.size ? `${picked.size} selected` : '';
    pickerGrid.replaceChildren(
      ...shown.map((row) => {
        const item = document.createElement('li');
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = picked.has(row.id);
        box.addEventListener('change', () => {
          if (box.checked) {
            if (photos.length + picked.size >= LIMIT.photos) {
              box.checked = false;
              notify(`There is room for ${LIMIT.photos} photos.`, 'error');
              return;
            }
            picked.add(row.id);
          } else picked.delete(row.id);
          pickerCount.textContent = picked.size ? `${picked.size} selected` : '';
        });
        const img = document.createElement('img');
        img.src = mediaUrl(admin, row.path);
        img.alt = '';
        img.loading = 'lazy';
        const name = document.createElement('span');
        name.className = 'small';
        name.textContent = row.file_name;
        label.append(box, img, name);
        item.append(label);
        return item;
      }),
    );
  }

  q('[data-action="choose-library"]').addEventListener('click', () => {
    if (photos.length >= LIMIT.photos) {
      notify(`There is room for ${LIMIT.photos} photos. Remove one to add another.`, 'error');
      return;
    }
    void run(async () => {
      const attached = new Set(photos.map((p) => p.url));
      pickable = (await fetchLibrary(admin)).filter((row) => !attached.has(mediaUrl(admin, row.path)));
      picked.clear();
      pickerSearch.value = '';
      renderPicker();
      picker.showModal();
      pickerSearch.focus();
    });
  });

  pickerSearch.addEventListener('input', renderPicker);
  q('[data-action="picker-cancel"]').addEventListener('click', () => picker.close());

  q('[data-action="picker-add"]').addEventListener('click', () => {
    const chosen = pickable.filter((row) => picked.has(row.id));
    for (const row of chosen.slice(0, LIMIT.photos - photos.length)) {
      photos.push({ url: mediaUrl(admin, row.path), alt: row.alt ?? '' });
    }
    picker.close();
    if (!chosen.length) return;
    renderPhotos();
    dirty.value = true;
    notify(`Added ${chosen.length} ${chosen.length === 1 ? 'photo' : 'photos'} from the library. Save to keep them.`);
  });

  async function openProduct(id: string | null): Promise<void> {
    await fetchCategories();
    if (!categories.length) {
      throw new Problem('Add a category first, for example "Mini diggers". Then you can add equipment to it.');
    }

    let row: ProductRow | null = null;
    if (id) {
      const { data, error } = await supabase.from('hire_products').select(PRODUCT_COLUMNS).eq('id', id).single();
      if (error) throw error;
      row = data as ProductRow;
    }

    description ??= createRichText(admin, q('[data-rich-text]'), markDirty);

    filling = true;
    currentProduct = row;
    slugTouched = Boolean(row);
    const defaultCategory = startingCategory();
    renderCategoryOptions(row?.category_id ?? defaultCategory);
    productField<HTMLInputElement>('title').value = row?.title ?? '';
    productField<HTMLInputElement>('make').value = row?.make ?? '';
    productField<HTMLInputElement>('model').value = row?.model ?? '';
    productField<HTMLTextAreaElement>('summary').value = row?.summary ?? '';
    productField<HTMLInputElement>('slug').value = row?.slug ?? '';
    productField<HTMLInputElement>('price_from').value = row?.price_from ?? '';
    productField<HTMLInputElement>('featured').checked = row?.featured ?? false;
    productField<HTMLInputElement>('sort_order').value = String(row?.sort_order ?? 0);
    productField<HTMLInputElement>('seo_title').value = row?.seo_title ?? '';
    productField<HTMLTextAreaElement>('seo_description').value = row?.seo_description ?? '';
    productField<HTMLTextAreaElement>('suited_for').value = (row?.suited_for ?? []).join('\n');
    specs = (Array.isArray(row?.specs) ? row!.specs : []).map((s) => ({ label: s.label ?? '', value: s.value ?? '' }));
    photos = (Array.isArray(row?.images) ? row!.images : []).map((p) => ({ url: p.url, alt: p.alt ?? '' }));
    void discardUnsavedUpload();
    datasheet =
      row?.datasheet_path && row.datasheet_name
        ? { path: row.datasheet_path, name: row.datasheet_name, size: row.datasheet_size ?? 0 }
        : null;
    renderSpecs();
    renderPhotos();
    renderDatasheet();
    description.setHtml(row?.description_html ?? '');
    filling = false;
    dirty.value = false;

    refreshProductState();
    section = 'list';
    admin.show('product');
    productField<HTMLInputElement>('title').focus();
  }

  function refreshProductState(): void {
    const published = currentProduct?.status === 'published';
    const category = currentProduct ? categoryById(currentProduct.category_id) : null;
    const live = published && category?.status === 'published';

    productPublish.textContent = published ? 'Save changes' : 'Publish';
    productDraft.hidden = published;
    productUnpublish.hidden = !published;
    productDelete.hidden = !currentProduct;
    productDelete.textContent = 'Delete equipment';
    productDelete.dataset.armed = '';
    productLink.hidden = !live;
    if (live && currentProduct && category) productLink.href = `/hire/${category.slug}/${currentProduct.slug}`;
    productHiddenNote.hidden = !(published && !live);

    if (!currentProduct) productStateEl.textContent = 'New equipment, not saved yet';
    else if (published) productStateEl.textContent = `Published, last saved ${formatDateTime(currentProduct.updated_at)}`;
    else productStateEl.textContent = `Draft, last saved ${formatDateTime(currentProduct.updated_at)}`;
  }

  productForm.addEventListener('submit', (event) => event.preventDefault());

  productForm.addEventListener('input', (event) => {
    if (filling) return;
    dirty.value = true;
    const target = event.target as HTMLInputElement;
    if (target.name === 'slug') slugTouched = true;
    if (target.name === 'title' && !slugTouched) {
      productField<HTMLInputElement>('slug').value = slugify(target.value, LIMIT.productSlug);
    }
  });

  productForm.addEventListener('change', (event) => {
    if ((event.target as HTMLInputElement).name === 'featured' || (event.target as HTMLElement) === productCategory) {
      markDirty();
    }
  });

  productField<HTMLInputElement>('slug').addEventListener('blur', (event) => {
    const input = event.currentTarget as HTMLInputElement;
    input.value = slugify(input.value, LIMIT.productSlug);
  });

  function readSpecs(): Spec[] {
    const filled = specs
      .map((s) => ({ label: s.label.trim(), value: s.value.trim() }))
      .filter((s) => s.label || s.value);
    if (filled.some((s) => !s.label || !s.value)) {
      throw new Problem('Each specification needs a label and a value. Fill in or remove the half-empty one.');
    }
    if (filled.length > LIMIT.specs) throw new Problem(`There is room for ${LIMIT.specs} specifications.`);
    if (filled.some((s) => s.label.length > LIMIT.specLabel || s.value.length > LIMIT.specValue)) {
      throw new Problem('One of the specifications is too long. Shorten it and save again.');
    }
    return filled;
  }

  function readSuited(): string[] {
    const items = [
      ...new Set(
        productField<HTMLTextAreaElement>('suited_for')
          .value.split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
      ),
    ];
    if (items.length > LIMIT.suited) {
      throw new Problem(`"Suited to" has room for ${LIMIT.suited} jobs. You have ${items.length}.`);
    }
    const long = items.find((item) => item.length > LIMIT.suitedItem);
    if (long) throw new Problem(`"${long.slice(0, 30)}..." is too long for "Suited to". Keep each line under ${LIMIT.suitedItem} characters.`);
    return items;
  }

  async function saveProduct(status: Status): Promise<void> {
    const titleInput = productField<HTMLInputElement>('title');
    const slugInput = productField<HTMLInputElement>('slug');
    const summaryInput = productField<HTMLTextAreaElement>('summary');
    const title = text(titleInput.value);
    const slug = slugify(slugInput.value || title, LIMIT.productSlug);
    const categoryId = productCategory.value;

    if (!title) {
      titleInput.focus();
      throw new Problem('Give the equipment a name before saving.');
    }
    if (!categoryById(categoryId)) {
      productCategory.focus();
      throw new Problem('Choose a category for the equipment.');
    }
    if (!slug) {
      slugInput.focus();
      throw new Problem('Add a web address for the equipment.');
    }
    if (status === 'published' && !text(summaryInput.value)) {
      summaryInput.focus();
      throw new Problem('Add a short summary before publishing. Google shows it in search results.');
    }

    const descriptionHtml = description && !description.isEmpty() ? description.html() : '';
    if (descriptionHtml.length > LIMIT.description) {
      throw new Problem('The description is too long. Shorten it and save again.');
    }

    const wasPublished = currentProduct?.status === 'published';
    const payload = {
      category_id: categoryId,
      slug,
      title,
      make: orNull(productField<HTMLInputElement>('make').value),
      model: orNull(productField<HTMLInputElement>('model').value),
      summary: orNull(summaryInput.value),
      description_html: descriptionHtml,
      specs: readSpecs(),
      suited_for: readSuited(),
      images: photos.map((p) => ({ url: p.url, alt: p.alt.trim() })),
      datasheet_path: datasheet?.path ?? null,
      datasheet_name: datasheet?.name ?? null,
      datasheet_size: datasheet?.size ?? null,
      price_from: orNull(productField<HTMLInputElement>('price_from').value),
      featured: productField<HTMLInputElement>('featured').checked,
      sort_order: wholeNumber(productField<HTMLInputElement>('sort_order')),
      status,
      seo_title: orNull(productField<HTMLInputElement>('seo_title').value),
      seo_description: orNull(productField<HTMLTextAreaElement>('seo_description').value),
    };

    const request = currentProduct
      ? supabase.from('hire_products').update(payload).eq('id', currentProduct.id).select(PRODUCT_COLUMNS).single()
      : supabase.from('hire_products').insert(payload).select(PRODUCT_COLUMNS).single();
    const { data, error } = await request;
    if (error) throw error;

    const replacedSheet = currentProduct?.datasheet_path ?? null;
    currentProduct = data as ProductRow;
    unsavedUpload = null;
    if (replacedSheet && replacedSheet !== currentProduct.datasheet_path) void removeDatasheetFile(replacedSheet);
    slugInput.value = currentProduct.slug;
    slugTouched = true;
    dirty.value = false;
    refreshProductState();

    const category = categoryById(currentProduct.category_id);
    const hiddenByCategory = category?.status !== 'published';
    if (status === 'published' && hiddenByCategory) {
      notify(`Saved as published, but "${category?.name ?? 'its category'}" is a draft, so it will not show until that category is published.`);
    } else if (status === 'published' && !wasPublished) {
      notify('Published. It can take up to a minute to appear on the website.');
    } else if (status === 'published') notify('Changes saved. They can take up to a minute to appear on the website.');
    else if (wasPublished) notify('Unpublished. It is now a draft and no longer on the website.');
    else notify('Draft saved.');
  }

  productPublish.addEventListener('click', () => void run(() => saveProduct('published'), PRODUCT_MESSAGES));
  productDraft.addEventListener('click', () => void run(() => saveProduct('draft'), PRODUCT_MESSAGES));
  productUnpublish.addEventListener('click', () => void run(() => saveProduct('draft'), PRODUCT_MESSAGES));

  productDelete.addEventListener('click', () => {
    if (!currentProduct) return;
    if (!arm(productDelete, 'Press again to delete for good', refreshProductState)) return;
    const id = currentProduct.id;
    void run(async () => {
      refreshProductState();
      const sheetPath = currentProduct?.datasheet_path ?? null;
      const { error } = await supabase.from('hire_products').delete().eq('id', id);
      if (error) throw error;
      dirty.value = false;
      if (sheetPath) void removeDatasheetFile(sheetPath);
      void discardUnsavedUpload();
      await loadList();
      notify('Equipment deleted.');
    }, PRODUCT_MESSAGES);
  });

  // ---------- spreadsheets: export and import ----------
  // The rules (draft only, empty cells keep what is saved, all or nothing) are in admin-sheets.ts.

  const sheetFile = q<HTMLInputElement>('[data-file="sheet"]');
  const importTitle = q('[data-import-title]');
  const importSummary = q('[data-import-summary]');
  const importNotes = q<HTMLUListElement>('[data-import-notes]');
  const importTable = q<HTMLElement>('[data-import-table]');
  const importRows = q<HTMLTableSectionElement>('[data-import-rows]');
  const importApply = q<HTMLButtonElement>('[data-action="import-apply"]');
  let importKind: SheetKind = 'products';
  let plan: ImportPlan | null = null;

  /** Everything saved now, read fresh: what an export writes and an import compares with. */
  async function sheetContext(): Promise<SheetContext> {
    const [{ data, error }, library] = await Promise.all([
      supabase.from('hire_products').select(PRODUCT_COLUMNS).order('sort_order').order('title').limit(2000),
      fetchLibrary(admin),
      fetchCategories(),
    ]);
    if (error) throw error;
    return {
      categories,
      products: (data ?? []) as ProductRow[],
      library: library.map((row) => ({ file_name: row.file_name, alt: row.alt, url: mediaUrl(admin, row.path) })),
      bucketPrefix: mediaUrl(admin, 'x').slice(0, -1),
      normaliseHtml: normaliseRichText,
    };
  }

  function download(name: string, csv: string): void {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }

  const today = () => new Date().toISOString().slice(0, 10);

  async function exportSheet(kind: SheetKind): Promise<void> {
    const ctx = await sheetContext();
    const rows = kind === 'categories' ? exportCategories(ctx) : exportProducts(ctx);
    download(`hoddesdon-${SHEETS[kind].file}-${today()}.csv`, toCsv(rows));
    notify(`Exported ${plural(rows.length - 1, SHEETS[kind].one, SHEETS[kind].many)}.`);
  }

  function chooseImport(kind: SheetKind): void {
    importKind = kind;
    sheetFile.click();
  }

  for (const kind of ['products', 'categories'] as SheetKind[]) {
    q(`[data-action="export-${kind}"]`).addEventListener('click', () => void run(() => exportSheet(kind)));
    q(`[data-action="import-${kind}"]`).addEventListener('click', () => chooseImport(kind));
    q(`[data-action="template-${kind}"]`).addEventListener('click', () => {
      download(`hoddesdon-${SHEETS[kind].file}-template.csv`, toCsv([SHEETS[kind].headers]));
    });
  }
  q('[data-action="import-again"]').addEventListener('click', () => chooseImport(importKind));
  scope.querySelectorAll<HTMLButtonElement>('[data-action="import-cancel"]').forEach((button) =>
    button.addEventListener('click', () => {
      plan = null;
      admin.show('sheets');
    }),
  );

  sheetFile.addEventListener('change', () => {
    const file = sheetFile.files?.[0];
    sheetFile.value = '';
    if (!file) return;
    void run(async () => {
      if (/\.(xlsx|xlsm|xls|numbers|ods)$/i.test(file.name)) {
        throw new Problem(
          'That is a spreadsheet file, not a CSV. In Excel use File, Save As, "CSV UTF-8". ' +
            'In Numbers use File, Export To, CSV. In Google Sheets use File, Download, CSV.',
        );
      }
      if (file.size > MAX_FILE_BYTES) throw new Problem('That file is over 5 MB. Split it into smaller files.');
      notify('Checking the file.');
      const [text, ctx] = await Promise.all([readCsvFile(file), sheetContext()]);
      plan = planImport(importKind, text, ctx);
      renderPlan(file.name);
      admin.show('import');
      q('p[data-status]').hidden = true; // "Checking the file" is done; the check itself says the rest.
      importTitle.focus();
    });
  });

  function renderPlan(fileName: string): void {
    if (!plan) return;
    const sheet = SHEETS[plan.kind];
    const failed = plan.rows.filter((r) => r.action === 'error');
    const changing = plan.rows.filter((r) => r.action === 'new' || r.action === 'update');
    const added = changing.filter((r) => r.action === 'new').length;
    const changed = changing.length - added;
    const unchanged = plan.rows.filter((r) => r.action === 'same').length;
    const live = changing.filter((r) => r.live).length;
    const hidden = changing.reduce((n, r) => n + r.hides, 0);
    const bad = plan.fileErrors.length > 0 || failed.length > 0;
    const notes: string[] = [];
    let summary: string;

    importTitle.textContent = plan.kind === 'categories' ? 'Check the categories import' : 'Check the equipment import';
    if (plan.fileErrors.length) {
      summary = `"${fileName}" cannot be imported, so nothing has been saved.`;
      notes.push(...plan.fileErrors);
    } else if (failed.length) {
      summary = `Nothing has been saved. ${plural(failed.length, 'row needs', 'rows need')} fixing in your spreadsheet first, then import it again.`;
    } else if (!plan.rows.length) {
      summary = 'The file has headings but no rows, so there is nothing to save.';
    } else if (!changing.length) {
      summary = 'Nothing to save: every row matches what is already saved.';
    } else {
      const parts = [added ? `${added} new` : '', changed ? `${changed} changed` : ''].filter(Boolean);
      summary =
        `${parts.join(' and ')} ${changing.length === 1 ? sheet.one : sheet.many} will be saved as ` +
        `${changing.length === 1 ? 'a draft' : 'drafts'}, for you to check and publish.`;
      if (unchanged) summary += ` ${plural(unchanged, 'row has', 'rows have')} no changes and will be left alone.`;
      if (live) {
        notes.push(`${live} of them ${live === 1 ? 'is' : 'are'} on the website now and will go back to draft until you publish again.`);
      }
      if (hidden) {
        notes.push(
          `While ${live === 1 ? 'that category is a draft' : 'those categories are drafts'}, ` +
            `${plural(hidden, 'published piece', 'published pieces')} of equipment in ${live === 1 ? 'it' : 'them'} ` +
            'will not show on the website either.',
        );
      }
    }
    if (plan.ignoredColumns.length && !plan.fileErrors.length) {
      notes.push(`These columns were not recognised and are ignored: ${plan.ignoredColumns.join(', ')}.`);
    }

    importSummary.textContent = summary;
    importSummary.dataset.kind = bad ? 'error' : '';
    importNotes.replaceChildren(
      ...notes.map((note) => {
        const item = document.createElement('li');
        item.textContent = note;
        return item;
      }),
    );
    importNotes.hidden = !notes.length;

    const shown = failed.length ? failed : changing;
    importTable.hidden = plan.fileErrors.length > 0 || !shown.length;
    importRows.replaceChildren(
      ...shown.map((r) => {
        const tr = document.createElement('tr');
        if (r.action === 'error') tr.dataset.kind = 'error';
        let what: string | string[];
        if (r.action === 'error') what = r.errors;
        else if (r.action === 'new') what = 'New';
        else {
          what = `Changes ${r.changes.join(', ')}.`;
          if (r.live) what += ' On the website now: goes back to draft.';
          if (r.hides) what += ` Hides ${plural(r.hides, 'published piece', 'published pieces')} of equipment until published again.`;
        }
        for (const text of [String(r.row), r.name || '(no name)', r.slug, what]) {
          const td = document.createElement('td');
          // Each problem on its own line, so a row with several is easy to work through.
          if (Array.isArray(text)) {
            td.append(
              ...text.map((line) => {
                const p = document.createElement('p');
                p.textContent = line;
                return p;
              }),
            );
          } else td.textContent = text;
          tr.append(td);
        }
        return tr;
      }),
    );

    importApply.hidden = bad || !changing.length;
    importApply.textContent = `Save ${changing.length} as ${changing.length === 1 ? 'a draft' : 'drafts'}`;
  }

  async function applyImport(): Promise<void> {
    if (!plan?.payload.length) return;
    const { kind, payload } = plan;
    const table = kind === 'categories' ? 'hire_categories' : 'hire_products';

    // Someone may have saved one of these rows since the file was checked.
    const { data, error } = await supabase.from(table).select('slug, updated_at').limit(5000);
    if (error) throw error;
    const moved = applyCheck(plan, (data ?? []) as { slug: string; updated_at: string | null }[]);
    if (moved.length) {
      throw new Problem(
        `${moved.length === 1 ? `"${moved[0]}" was` : `${moved.length} of these rows were`} changed or added by ` +
          'someone else after you checked this file. Nothing was saved. Import the file again to see the latest.',
      );
    }

    // One request: the database saves every row or none of them.
    notify(`Saving ${plural(payload.length, SHEETS[kind].one, SHEETS[kind].many)}.`);
    const { error: saveError } = await supabase.from(table).upsert(payload, { onConflict: 'slug' });
    if (saveError) throw saveError;

    plan = null;
    await loadList(kind === 'products' ? 'list' : 'categories');
    if (kind === 'products') {
      filterSelect.value = '';
      statusSelect.value = 'draft';
      renderProducts();
    }
    notify(
      `Saved ${plural(payload.length, SHEETS[kind].one, SHEETS[kind].many)} as ${payload.length === 1 ? 'a draft' : 'drafts'}. ` +
        (kind === 'products' ? 'The list now shows drafts only. ' : '') +
        'Check them, then publish.',
    );
  }

  importApply.addEventListener('click', () => void run(applyImport, IMPORT_MESSAGES));
}
