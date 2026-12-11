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
  stem,
  type MediaRow,
  type UsedBy,
} from './admin-media';

interface ProductRow {
  id: string;
  slug: string;
  title: string;
  status: 'draft' | 'published';
  images: { url: string; alt: string }[] | null;
}

interface Match {
  product: ProductRow;
  add: { media: MediaRow; url: string; order: number }[];
  overflow: number;
}

const MAX_PHOTOS = 12;
const BATCH_LIMIT = 300;

// Filled in by start(); startAdmin() calls it once an editor is signed in.
let loadLibrary: () => Promise<void> = async () => {};

const admin = startAdmin({
  editorViews: ['library', 'match'],
  home: () => loadLibrary(),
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
  const applyMatchButton = q<HTMLButtonElement>('[data-action="apply-match"]');

  let library: MediaRow[] = [];
  let usage = new Map<string, UsedBy[]>();
  let pending: Match[] = [];

  const usedBy = (row: MediaRow) => usage.get(mediaUrl(admin, row.path)) ?? [];

  // ---------- list ----------

  loadLibrary = async function (): Promise<void> {
    [library, usage] = await Promise.all([fetchLibrary(admin), fetchUsage(admin)]);
    render();
    admin.show('library');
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

  async function prepareMatch(): Promise<void> {
    const [{ data, error }, freshLibrary] = await Promise.all([
      supabase.from('hire_products').select('id, slug, title, status, images').limit(2000),
      fetchLibrary(admin),
    ]);
    if (error) throw error;
    library = freshLibrary;
    const products = (data ?? []) as ProductRow[];
    const bySlug = new Map(products.map((p) => [p.slug, p]));

    // "slug.jpg" is photo 1; "slug-2.jpg" photo 2, and so on. An exact web address wins,
    // so a photo called "dumper-2.jpg" goes to equipment called dumper-2 if there is one.
    const found = new Map<string, Match['add']>();
    for (const media of library) {
      const s = stem(media.file_name);
      let product = bySlug.get(s);
      let order = 1;
      if (!product) {
        const numbered = s.match(/^(.+)-(\d{1,2})$/);
        if (numbered) {
          product = bySlug.get(numbered[1]!);
          order = Number(numbered[2]);
        }
      }
      if (!product) continue;
      const list = found.get(product.id) ?? [];
      list.push({ media, url: mediaUrl(admin, media.path), order });
      found.set(product.id, list);
    }

    pending = [];
    for (const product of products) {
      const candidates = (found.get(product.id) ?? []).sort(
        (a, b) => a.order - b.order || a.media.file_name.localeCompare(b.media.file_name),
      );
      const existing = new Set((product.images ?? []).map((i) => i.url));
      const fresh = candidates.filter((c) => !existing.has(c.url));
      if (!fresh.length) continue;
      const room = Math.max(0, MAX_PHOTOS - existing.size);
      pending.push({ product, add: fresh.slice(0, room), overflow: Math.max(0, fresh.length - room) });
    }
    pending.sort((a, b) => a.product.title.localeCompare(b.product.title));
    renderMatch();
    admin.show('match');
  }

  function renderMatch(): void {
    const photos = pending.reduce((n, m) => n + m.add.length, 0);
    const live = pending.filter((m) => m.product.status === 'published' && m.add.length).length;
    applyMatchButton.hidden = photos === 0;

    if (!photos) {
      matchSummaryEl.textContent =
        'No new matches. Either no photo is named after a web address, or the matching photos are already attached.';
    } else {
      matchSummaryEl.textContent =
        `${photos} ${photos === 1 ? 'photo matches' : 'photos match'} ${pending.length} ` +
        `${pending.length === 1 ? 'piece' : 'pieces'} of equipment. They will be added after any photos already there.` +
        (live
          ? ` ${live} ${live === 1 ? 'is' : 'are'} on the website now and will go back to draft until you publish again.`
          : ' Each one is saved as a draft.');
    }

    matchesEl.replaceChildren(
      ...pending.map((match) => {
        const item = document.createElement('li');
        const title = document.createElement('strong');
        title.textContent = match.product.title;
        const sub = document.createElement('span');
        sub.className = 'admin__sub';
        sub.textContent = match.add.map((a) => a.media.file_name).join(', ');
        title.append(sub);

        const thumbs = document.createElement('span');
        thumbs.className = 'admin__thumbs';
        for (const a of match.add) {
          const img = document.createElement('img');
          img.src = a.url;
          img.alt = '';
          thumbs.append(img);
        }

        const note = document.createElement('span');
        note.className = 'small';
        const notes = [];
        if (match.product.status === 'published') notes.push('Live now: goes back to draft');
        if (match.overflow) notes.push(`${match.overflow} more did not fit (12 photos at most)`);
        note.textContent = notes.join('. ');

        item.append(title, thumbs, note);
        return item;
      }),
    );
  }

  async function applyMatch(): Promise<void> {
    const work = pending.filter((m) => m.add.length);
    const failed: string[] = [];
    let photos = 0;
    for (const [i, match] of work.entries()) {
      notify(`Attaching photos ${i + 1} of ${work.length}: ${match.product.title}`);
      const images = [
        ...(match.product.images ?? []),
        ...match.add.map((a) => ({ url: a.url, alt: a.media.alt ?? '' })),
      ];
      // Imports and matches always leave equipment as a draft to review.
      const { error } = await supabase
        .from('hire_products')
        .update({ images, status: 'draft' })
        .eq('id', match.product.id);
      if (error) {
        console.error(error);
        failed.push(match.product.title);
      } else {
        photos += match.add.length;
      }
    }
    pending = [];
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
      pending = [];
      void run(loadLibrary);
    }),
  );
}
