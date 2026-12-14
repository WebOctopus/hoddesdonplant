// The Photos library at /admin/photos. Who may change what is enforced by row
// level security on public.hire_media and the hire-images storage rules; this
// file only drives the page.

import { Problem, startAdmin, type Admin } from './admin-core';
import {
  MEDIA_BUCKET,
  addToLibrary,
  fetchLibrary,
  fetchUsage,
  filesFromDrop,
  mediaUrl,
  nameKey,
  nameProblem,
  type MediaRow,
  type UsedBy,
} from './admin-media';
import { suggestMatches, type PhotoMatch } from './admin-match';

interface ProductRow {
  id: string;
  slug: string;
  title: string;
  make: string | null;
  model: string | null;
  category_id: string;
  status: 'draft' | 'published';
  images: { url: string; alt: string }[] | null;
}

interface CategoryRow {
  id: string;
  name: string;
}

const MAX_PHOTOS = 12;
const BATCH_LIMIT = 300;

// Filled in by start(); startAdmin() calls it once an editor is signed in, and
// when a menu link or Back opens a view on this page.
let route: (hash: string) => Promise<void> = async () => {};

const admin = startAdmin({
  editorViews: ['library', 'match'],
  route: (_admin, hash) => route(hash),
  nav: { library: 'photos', match: 'match' },
  hashes: { library: '', match: '#match' },
  messages: { '23505': 'Another photo already has that name. Choose a different one.' },
});

if (admin) start(admin);

function start(admin: Admin): void {
  const { scope, q, notify, run, supabase } = admin;

  const libraryEl = q<HTMLUListElement>('[data-library]');
  const emptyEl = q('[data-library-empty]');
  const countEl = q('[data-library-count]');
  const searchInput = q<HTMLInputElement>('#library-search');
  const filterSelect = q<HTMLSelectElement>('#library-filter');
  const template = q<HTMLTemplateElement>('[data-media-template]');
  const dropZone = q('[data-drop]');
  const filesInput = q<HTMLInputElement>('[data-file="photos"]');
  const folderInput = q<HTMLInputElement>('[data-file="folder"]');
  // Picks a whole folder; set here because the attribute is not in the HTML standard.
  folderInput.webkitdirectory = true;
  const matchesEl = q<HTMLUListElement>('[data-matches]');
  const matchSummaryEl = q('[data-match-summary]');
  const matchNotesEl = q<HTMLUListElement>('[data-match-notes]');
  const applyMatchButton = q<HTMLButtonElement>('[data-action="apply-match"]');

  let library: MediaRow[] = [];
  let usage = new Map<string, UsedBy[]>();
  // The match screen: a suggestion per unused photo, and the editor's choice for each.
  let matches: PhotoMatch[] = [];
  const choice = new Map<string, string>();
  let matchProducts = new Map<string, ProductRow>();
  let matchMedia = new Map<string, MediaRow>();

  const usedBy = (row: MediaRow) => usage.get(mediaUrl(admin, row.path)) ?? [];

  // ---------- list ----------

  async function loadLibrary(): Promise<void> {
    [library, usage] = await Promise.all([fetchLibrary(admin), fetchUsage(admin)]);
    render();
    admin.show('library');
  }

  route = async (hash: string): Promise<void> => {
    matches = [];
    choice.clear();
    if (hash === '#match') await prepareMatch();
    else await loadLibrary();
  };

  function render(): void {
    const term = nameKey(searchInput.value);
    const filter = filterSelect.value;
    const shown = library.filter((row) => {
      if (term && !nameKey(row.file_name).includes(term)) return false;
      const used = usedBy(row).length > 0;
      if (filter === 'unused' && used) return false;
      if (filter === 'used' && !used) return false;
      return true;
    });

    const total = library.length;
    countEl.textContent =
      shown.length === total ? `${total} ${total === 1 ? 'photo' : 'photos'}` : `Showing ${shown.length} of ${total}`;
    emptyEl.hidden = total > 0;
    libraryEl.replaceChildren(...shown.map(card));
  }

  function card(row: MediaRow): HTMLLIElement {
    const item = template.content.firstElementChild!.cloneNode(true) as HTMLLIElement;
    const img = item.querySelector('img')!;
    img.src = mediaUrl(admin, row.path);
    img.alt = row.alt ?? '';

    const nameInput = item.querySelector<HTMLInputElement>('[data-media-name]')!;
    const altInput = item.querySelector<HTMLInputElement>('[data-media-alt]')!;
    nameInput.value = row.file_name;
    altInput.value = row.alt ?? '';

    const users = usedBy(row);
    const usedEl = item.querySelector<HTMLElement>('[data-media-used]')!;
    usedEl.textContent = users.length ? `Used on: ${users.map((u) => u.title).join(', ')}` : 'Not used yet';

    nameInput.addEventListener('change', () => {
      const next = nameInput.value.trim();
      if (next === row.file_name) return;
      const problem = nameProblem(next);
      if (problem) {
        notify(problem, 'error');
        nameInput.value = row.file_name;
        return;
      }
      void run(async () => {
        const { error } = await supabase.from('hire_media').update({ file_name: next }).eq('id', row.id);
        if (error) {
          nameInput.value = row.file_name;
          throw error;
        }
        row.file_name = next;
        notify(`Renamed to "${next}".`);
      });
    });

    altInput.addEventListener('change', () => {
      const next = altInput.value.trim();
      void run(async () => {
        const { error } = await supabase
          .from('hire_media')
          .update({ alt: next || null })
          .eq('id', row.id);
        if (error) throw error;
        row.alt = next || null;
        notify('Description saved. It is used when the photo is added to equipment from now on.');
      });
    });

    item.querySelector('[data-media-action="copy"]')!.addEventListener('click', () => {
      void navigator.clipboard
        ?.writeText(row.file_name)
        .then(() => notify(`Copied "${row.file_name}".`))
        .catch(() => notify('Could not copy. Select the name and copy it instead.', 'error'));
    });

    const deleteButton = item.querySelector<HTMLButtonElement>('[data-media-action="delete"]')!;
    // Only unused photos can be deleted here, so nothing on the website loses its picture.
    deleteButton.hidden = users.length > 0;
    let armed: number | undefined;
    deleteButton.addEventListener('click', () => {
      if (deleteButton.dataset.armed !== 'yes') {
        deleteButton.dataset.armed = 'yes';
        deleteButton.textContent = 'Press again to delete';
        armed = window.setTimeout(() => {
          deleteButton.dataset.armed = '';
          deleteButton.textContent = 'Delete';
        }, 5000);
        return;
      }
      window.clearTimeout(armed);
      void run(async () => {
        // The library entry first: if the file then fails to go, it is only an unlisted file.
        const { error } = await supabase.from('hire_media').delete().eq('id', row.id);
        if (error) throw error;
        await supabase.storage.from(MEDIA_BUCKET).remove([row.path]);
        library = library.filter((r) => r.id !== row.id);
        render();
        notify(`Deleted "${row.file_name}".`);
      });
    });

    return item;
  }

  searchInput.addEventListener('input', render);
  filterSelect.addEventListener('change', render);

  // ---------- adding photos ----------

  async function upload(files: File[]): Promise<void> {
    if (!files.length) return;
    if (files.length > BATCH_LIMIT) {
      throw new Problem(`That is ${files.length} files. Add up to ${BATCH_LIMIT} at a time.`);
    }
    const taken = new Set(library.map((row) => nameKey(row.file_name)));
    const added: MediaRow[] = [];
    const duplicates: string[] = [];
    const wrongType: string[] = [];

    for (const [i, file] of files.entries()) {
      notify(`Uploading ${i + 1} of ${files.length}: ${file.name}`);
      const result = await addToLibrary(admin, file, taken, 'skip');
      if ('added' in result) added.push(result.added);
      else if (result.skipped === 'duplicate') duplicates.push(result.name);
      else wrongType.push(result.name);
    }

    library = [...added, ...library];
    render();

    const parts = [`Added ${added.length} ${added.length === 1 ? 'photo' : 'photos'}.`];
    if (duplicates.length) {
      parts.push(`Left out ${duplicates.length} already in the library: ${list(duplicates)}.`);
    }
    if (wrongType.length) {
      parts.push(
        `Left out ${wrongType.length} that ${wrongType.length === 1 ? "isn't" : "aren't"} JPEG, PNG or WebP: ${list(wrongType)}. ` +
          'iPhone photos (HEIC) need saving as JPEG first.',
      );
    }
    notify(parts.join(' '), duplicates.length || wrongType.length ? 'error' : 'info');
  }

  const list = (names: string[]) => (names.length > 5 ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more` : names.join(', '));

  q('[data-action="choose-files"]').addEventListener('click', () => filesInput.click());
  q('[data-action="choose-folder"]').addEventListener('click', () => folderInput.click());

  for (const input of [filesInput, folderInput]) {
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []).filter((f) => !f.name.startsWith('.'));
      input.value = '';
      void run(() => upload(files));
    });
  }

  dropZone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropZone.dataset.over = 'yes';
  });
  dropZone.addEventListener('dragleave', () => (dropZone.dataset.over = ''));
  dropZone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropZone.dataset.over = '';
    if (!event.dataTransfer) return;
    // Read the drop straight away: the browser forgets it once this handler returns.
    const reading = filesFromDrop(event.dataTransfer);
    void run(async () => upload((await reading).filter((f) => !f.name.startsWith('.'))));
  });

  // ---------- match by file name ----------
  // Only photos not on any equipment yet are matched, so nothing already in use moves.
  // Each gets a suggestion (see admin-match.ts) in a drop-down the editor can change.

  async function prepareMatch(): Promise<void> {
    const [products, cats, freshLibrary, freshUsage] = await Promise.all([
      supabase.from('hire_products').select('id, slug, title, make, model, category_id, status, images').limit(2000),
      supabase.from('hire_categories').select('id, name').order('sort_order').order('name'),
      fetchLibrary(admin),
      fetchUsage(admin),
    ]);
    if (products.error) throw products.error;
    if (cats.error) throw cats.error;
    library = freshLibrary;
    usage = freshUsage;
    const productRows = (products.data ?? []) as ProductRow[];
    matchProducts = new Map(productRows.map((p) => [p.id, p]));
    const unused = library.filter((row) => usedBy(row).length === 0);
    matchMedia = new Map(unused.map((row) => [row.id, row]));

    matches = suggestMatches(unused, productRows);
    choice.clear();
    for (const m of matches) choice.set(m.photo.id, m.productId ?? '');
    renderMatch((cats.data ?? []) as CategoryRow[]);
    admin.show('match');
  }

  /** One drop-down, built once and copied into every row. */
  function productSelect(categories: CategoryRow[]): HTMLSelectElement {
    const select = document.createElement('select');
    const none = document.createElement('option');
    none.value = '';
    none.textContent = "Don't attach";
    select.append(none);
    const byCategory = new Map<string, ProductRow[]>();
    for (const p of matchProducts.values()) byCategory.set(p.category_id, [...(byCategory.get(p.category_id) ?? []), p]);
    for (const category of categories) {
      const list = (byCategory.get(category.id) ?? []).sort((a, b) => a.title.localeCompare(b.title, 'en', { numeric: true }));
      if (!list.length) continue;
      const group = document.createElement('optgroup');
      group.label = category.name;
      for (const p of list) {
        const option = document.createElement('option');
        option.value = p.id;
        option.textContent = p.title;
        group.append(option);
      }
      select.append(group);
    }
    return select;
  }

  function reasonText(m: PhotoMatch): string {
    if (m.reason === 'exact') return 'Named after its web address.';
    if (m.reason === 'suggested') return `Suggested from the name: ${m.because}.`;
    if (m.reason === 'choose') {
      return `${m.candidates.length} pieces of equipment fit equally well (${m.because}). Choose one.`;
    }
    return 'No match found from the name. Choose one, or leave it.';
  }

  function renderMatch(categories: CategoryRow[]): void {
    const base = productSelect(categories);
    matchesEl.replaceChildren(
      ...matches.map((m) => {
        const media = matchMedia.get(m.photo.id)!;
        const item = document.createElement('li');
        item.className = 'admin__pair';
        item.dataset.reason = m.reason;

        const img = document.createElement('img');
        img.src = mediaUrl(admin, media.path);
        img.alt = '';
        img.loading = 'lazy';

        const text = document.createElement('div');
        const name = document.createElement('strong');
        name.textContent = media.file_name;
        const why = document.createElement('span');
        why.className = 'small admin__pair-why';
        why.textContent = reasonText(m);
        text.append(name, why);

        const field = document.createElement('label');
        field.className = 'admin__pair-pick';
        const caption = document.createElement('span');
        caption.className = 'small muted';
        caption.textContent = 'Attach to';
        const select = base.cloneNode(true) as HTMLSelectElement;
        if (m.reason === 'choose') {
          // The equally good fits first, so the choice is one click.
          const group = document.createElement('optgroup');
          group.label = 'Best fits';
          for (const id of m.candidates) {
            const option = document.createElement('option');
            option.value = id;
            option.textContent = matchProducts.get(id)?.title ?? id;
            group.append(option);
          }
          select.firstElementChild!.after(group); // straight after "Don't attach"
        }
        select.value = choice.get(m.photo.id) ?? '';
        const live = document.createElement('span');
        live.className = 'small admin__pair-live';
        const showLive = () => {
          live.textContent =
            matchProducts.get(select.value)?.status === 'published' ? 'On the website now: goes back to draft.' : '';
        };
        showLive();
        select.addEventListener('change', () => {
          choice.set(m.photo.id, select.value);
          showLive();
          summariseMatch();
        });
        field.append(caption, select, live);

        item.append(img, text, field);
        return item;
      }),
    );
    summariseMatch();
  }

  /** What pressing the button would do now, for the photos and equipment chosen. */
  function plannedMatch(): { product: ProductRow; add: PhotoMatch[]; overflow: number }[] {
    const groups = new Map<string, PhotoMatch[]>();
    for (const m of matches) {
      const id = choice.get(m.photo.id);
      if (id) groups.set(id, [...(groups.get(id) ?? []), m]);
    }
    return [...groups]
      .map(([id, list]) => {
        const product = matchProducts.get(id)!;
        const add = list.sort((a, b) => a.order - b.order || a.photo.file_name.localeCompare(b.photo.file_name, 'en', { numeric: true }));
        const room = Math.max(0, MAX_PHOTOS - (product.images ?? []).length);
        return { product, add: add.slice(0, room), overflow: Math.max(0, add.length - room) };
      })
      .sort((a, b) => a.product.title.localeCompare(b.product.title, 'en', { numeric: true }));
  }

  function summariseMatch(): void {
    const plan = plannedMatch().filter((g) => g.add.length || g.overflow);
    const photos = plan.reduce((n, g) => n + g.add.length, 0);
    const items = plan.filter((g) => g.add.length).length;
    const live = plan.filter((g) => g.add.length && g.product.status === 'published').length;
    const undecided = matches.filter((m) => m.reason === 'choose' && !choice.get(m.photo.id)).length;
    const notes: string[] = [];

    if (!matches.length) {
      matchSummaryEl.textContent = 'No new matches. Every photo in the library is already on a piece of equipment.';
    } else if (!photos) {
      matchSummaryEl.textContent = 'Nothing chosen to attach yet. Pick equipment for the photos below.';
    } else {
      matchSummaryEl.textContent =
        `${photos} ${photos === 1 ? 'photo' : 'photos'} will be attached to ${items} ` +
        `${items === 1 ? 'piece' : 'pieces'} of equipment, after any photos already there, and saved as drafts.` +
        (live ? ` ${live} ${live === 1 ? 'is' : 'are'} on the website now and will go back to draft until you publish again.` : '');
    }
    if (undecided) notes.push(`${undecided} ${undecided === 1 ? 'photo needs' : 'photos need'} you to choose the equipment.`);
    for (const g of plan.filter((p) => p.overflow)) {
      notes.push(`"${g.product.title}" has room for ${MAX_PHOTOS} photos, so ${g.overflow} will be left off.`);
    }
    matchNotesEl.replaceChildren(
      ...notes.map((note) => {
        const li = document.createElement('li');
        li.textContent = note;
        return li;
      }),
    );
    matchNotesEl.hidden = !notes.length;
    applyMatchButton.hidden = photos === 0;
    applyMatchButton.textContent = `Attach ${photos} ${photos === 1 ? 'photo' : 'photos'}`;
  }

  async function applyMatch(): Promise<void> {
    const work = plannedMatch().filter((g) => g.add.length);
    const failed: string[] = [];
    let photos = 0;
    for (const [i, group] of work.entries()) {
      notify(`Attaching photos ${i + 1} of ${work.length}: ${group.product.title}`);
      const existing = group.product.images ?? [];
      const known = new Set(existing.map((image) => image.url));
      const images = [
        ...existing,
        ...group.add
          .map((m) => matchMedia.get(m.photo.id)!)
          .map((media) => ({ url: mediaUrl(admin, media.path), alt: media.alt ?? '' }))
          .filter((image) => !known.has(image.url)),
      ];
      // Imports and matches always leave equipment as a draft to review.
      const { error } = await supabase
        .from('hire_products')
        .update({ images, status: 'draft' })
        .eq('id', group.product.id);
      if (error) {
        console.error(error);
        failed.push(group.product.title);
      } else {
        photos += images.length - existing.length;
      }
    }
    matches = [];
    choice.clear();
    await loadLibrary();
    const done = work.length - failed.length;
    notify(
      `Attached ${photos} ${photos === 1 ? 'photo' : 'photos'} to ${done} ${done === 1 ? 'piece' : 'pieces'} of equipment, saved as drafts. ` +
        'Review them in Equipment, then publish.' +
        (failed.length ? ` These could not be saved, try again: ${failed.join(', ')}.` : ''),
      failed.length ? 'error' : 'info',
    );
  }

  q('[data-action="match"]').addEventListener('click', () => void run(prepareMatch));
  applyMatchButton.addEventListener('click', () => void run(applyMatch));
  scope.querySelectorAll<HTMLButtonElement>('[data-action="back"]').forEach((button) =>
    button.addEventListener('click', () => {
      matches = [];
      choice.clear();
      void run(loadLibrary);
    }),
  );
}
