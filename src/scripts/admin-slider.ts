// The home page slider at /admin/slider. Who may change what is enforced by row
// level security on public.hero_slides and the hire-images storage rules; this
// file only drives the page.

import { Problem, startAdmin, type Admin } from './admin-core';
import { ACCEPTED_TYPES, MEDIA_BUCKET, filesFromDrop, mediaUrl } from './admin-media';

type Focus = 'left' | 'centre' | 'right';

interface SlideRow {
  id: string;
  path: string;
  path_small: string | null;
  focus: Focus;
  sort_order: number;
  status: 'draft' | 'published';
}

const COLUMNS = 'id, path, path_small, focus, sort_order, status';
/** The most images the slider holds. The home page shows the same number (src/lib/hero.ts). */
const MAX_SLIDES = 8;
// Two sizes of each image: one for computers, one for phones.
const WIDE = 2000;
const SMALL = 1280;
const CONFIRM_MS = 5000;

let route: (hash: string) => Promise<void> = async () => {};

const admin = startAdmin({
  editorViews: ['slider'],
  route: (_admin, hash) => route(hash),
  nav: { slider: 'slider' },
  hashes: { slider: '' },
  messages: {
    '42P01': 'The slider is not switched on yet. Ask your web developer to apply the database change.',
    PGRST205: 'The slider is not switched on yet. Ask your web developer to apply the database change.',
  },
});

if (admin) start(admin);

function start(admin: Admin): void {
  const { q, notify, run, supabase } = admin;

  const listEl = q<HTMLOListElement>('[data-slides]');
  const emptyEl = q('[data-slides-empty]');
  const countEl = q('[data-slide-count]');
  const template = q<HTMLTemplateElement>('[data-slide-template]');
  const dropZone = q('[data-drop]');
  const filesInput = q<HTMLInputElement>('[data-file="slides"]');

  let slides: SlideRow[] = [];
  let armed: HTMLButtonElement | null = null;
  let armedTimer = 0;

  async function load(): Promise<void> {
    const { data, error } = await supabase.from('hero_slides').select(COLUMNS).order('sort_order').order('id');
    if (error) throw error;
    slides = (data ?? []) as SlideRow[];
    render();
    admin.show('slider');
  }

  route = async () => load();

  // ---------- list ----------

  function render(): void {
    disarm();
    const shown = slides.filter((s) => s.status === 'published').length;
    const total = slides.length;
    countEl.textContent = total
      ? `${total} of ${MAX_SLIDES} images, ${shown} in the slider${shown === 1 ? ' (one image does not slide)' : ''}`
      : '';
    emptyEl.hidden = total > 0;
    listEl.replaceChildren(...slides.map(card));
  }

  function card(row: SlideRow, index: number): HTMLLIElement {
    const item = template.content.firstElementChild!.cloneNode(true) as HTMLLIElement;
    item.dataset.id = row.id;
    const img = item.querySelector('img')!;
    img.src = mediaUrl(admin, row.path_small ?? row.path);
    img.dataset.focus = row.focus;

    item.querySelector('[data-slide-position]')!.textContent = `Image ${index + 1}`;
    const statusEl = item.querySelector<HTMLElement>('[data-slide-status]')!;
    statusEl.dataset.status = row.status;
    statusEl.textContent = row.status === 'published' ? 'In the slider' : 'Hidden';

    const focusSelect = item.querySelector<HTMLSelectElement>('[data-slide-focus]')!;
    focusSelect.value = row.focus;
    focusSelect.setAttribute('aria-label', `Image ${index + 1}: keep in view`);
    focusSelect.addEventListener('change', () => {
      const focus = focusSelect.value as Focus;
      void run(async () => {
        const { error } = await supabase.from('hero_slides').update({ focus }).eq('id', row.id);
        if (error) {
          focusSelect.value = row.focus;
          throw error;
        }
        row.focus = focus;
        img.dataset.focus = focus;
        notify(`Image ${index + 1} now keeps its ${focusSelect.selectedOptions[0].textContent!.toLowerCase()} in view.`);
      });
    });

    const button = (action: string) => item.querySelector<HTMLButtonElement>(`[data-slide-action="${action}"]`)!;
    const up = button('up');
    const down = button('down');
    const toggle = button('toggle');
    const del = button('delete');
    up.disabled = index === 0;
    down.disabled = index === slides.length - 1;
    toggle.textContent = row.status === 'published' ? 'Hide' : 'Show';
    // "Move up image 2", "Hide image 2": each button says which image it acts on.
    for (const b of [up, down, toggle, del]) b.setAttribute('aria-label', `${b.textContent} image ${index + 1}`);

    up.addEventListener('click', () => void run(() => move(index, -1)));
    down.addEventListener('click', () => void run(() => move(index, 1)));
    toggle.addEventListener('click', () => void run(() => setStatus(row, index)));
    del.addEventListener('click', () => {
      if (!arm(del, index)) return;
      void run(() => remove(row, index));
    });
    return item;
  }

  function focusButton(index: number, action: string): void {
    const row = listEl.children[Math.min(index, listEl.children.length - 1)];
    const target =
      row?.querySelector<HTMLButtonElement>(`[data-slide-action="${action}"]:not(:disabled)`) ??
      row?.querySelector<HTMLButtonElement>('[data-slide-action]:not(:disabled)') ??
      q<HTMLButtonElement>('[data-action="choose-images"]');
    target.focus();
  }

  // ---------- order, show and hide ----------

  /** Saves the order as 10, 20, 30 ... for every row whose number changed. */
  async function saveOrder(next: SlideRow[]): Promise<void> {
    for (const [i, row] of next.entries()) {
      const sort_order = (i + 1) * 10;
      if (row.sort_order === sort_order) continue;
      const { error } = await supabase.from('hero_slides').update({ sort_order }).eq('id', row.id);
      if (error) throw error;
      row.sort_order = sort_order;
    }
  }

  async function move(index: number, step: -1 | 1): Promise<void> {
    const target = index + step;
    if (target < 0 || target >= slides.length) return;
    const next = [...slides];
    [next[index], next[target]] = [next[target], next[index]];
    try {
      await saveOrder(next);
    } catch (error) {
      await load();
      throw error;
    }
    slides = next;
    render();
    focusButton(target, step === -1 ? 'up' : 'down');
    notify(`Moved to position ${target + 1}. The home page updates within about a minute.`);
  }

  async function setStatus(row: SlideRow, index: number): Promise<void> {
    const status = row.status === 'published' ? 'draft' : 'published';
    const { error } = await supabase.from('hero_slides').update({ status }).eq('id', row.id);
    if (error) throw error;
    row.status = status;
    render();
    focusButton(index, 'toggle');
    notify(
      status === 'published'
        ? `Image ${index + 1} is back in the slider. The home page updates within about a minute.`
        : `Image ${index + 1} is hidden. It stays here so you can show it again.`,
    );
  }

  // ---------- delete: press, then Confirm ----------

  function disarm(): void {
    window.clearTimeout(armedTimer);
    if (!armed) return;
    armed.textContent = 'Delete';
    delete armed.dataset.armed;
    armed.setAttribute('aria-label', armed.dataset.label ?? 'Delete');
    armed = null;
  }

  /** True on the second press of the same Delete button. */
  function arm(button: HTMLButtonElement, index: number): boolean {
    if (armed === button) {
      disarm();
      return true;
    }
    disarm();
    armed = button;
    button.dataset.label = button.getAttribute('aria-label') ?? 'Delete';
    button.dataset.armed = 'yes';
    button.textContent = 'Confirm';
    button.setAttribute('aria-label', `Confirm: delete image ${index + 1} for good`);
    notify(`Press Confirm to delete image ${index + 1} for good. It cannot be undone.`);
    armedTimer = window.setTimeout(disarm, CONFIRM_MS);
    return false;
  }

  async function remove(row: SlideRow, index: number): Promise<void> {
    const { data, error } = await supabase.from('hero_slides').delete().eq('id', row.id).select('id, path, path_small');
    if (error) throw error;
    // The files go too. If that fails the slider is still right; the file is just left behind.
    const files = ((data ?? []) as Pick<SlideRow, 'path' | 'path_small'>[])
      .flatMap((r) => [r.path, r.path_small])
      .filter((p): p is string => Boolean(p));
    if (files.length) void supabase.storage.from(MEDIA_BUCKET).remove(files);
    await load();
    focusButton(index, 'delete');
    notify('Image deleted. The home page updates within about a minute.');
  }

  // ---------- adding ----------

  async function addOne(file: File, sort_order: number): Promise<SlideRow> {
    const wide = await admin.uploadImageWithPath(MEDIA_BUCKET, file, { maxWidth: WIDE, suffix: '-slide' });
    let small: { path: string } | null = null;
    try {
      small = await admin.uploadImageWithPath(MEDIA_BUCKET, file, { maxWidth: SMALL, suffix: '-slide-small' });
      const { data, error } = await supabase
        .from('hero_slides')
        .insert({ path: wide.path, path_small: small.path, sort_order })
        .select(COLUMNS)
        .single();
      if (error) throw error;
      return data as SlideRow;
    } catch (error) {
      // Do not leave files behind that the slider does not know about.
      await supabase.storage.from(MEDIA_BUCKET).remove([wide.path, ...(small ? [small.path] : [])]);
      throw error;
    }
  }

  async function addFiles(files: File[]): Promise<void> {
    const images = files.filter((f) => ACCEPTED_TYPES.includes(f.type));
    const wrongType = files.length - images.length;
    if (!images.length) {
      throw new Problem(
        files.length ? 'None of those are JPEG, PNG or WebP images.' : 'No images were chosen.',
      );
    }
    const room = MAX_SLIDES - slides.length;
    if (room <= 0) {
      throw new Problem(`The slider holds up to ${MAX_SLIDES} images. Delete one before adding another.`);
    }
    const taking = images.slice(0, room);
    let order = slides.reduce((max, s) => Math.max(max, s.sort_order), 0);
    let added = 0;
    try {
      for (const [i, file] of taking.entries()) {
        notify(`Adding image ${i + 1} of ${taking.length}.`);
        order += 10;
        slides.push(await addOne(file, order));
        added++;
      }
    } finally {
      // Whatever was added before a failure is shown.
      render();
    }
    const notes = [
      `${added} ${added === 1 ? 'image' : 'images'} added to the end of the slider. The home page updates within about a minute.`,
    ];
    if (images.length > taking.length) {
      notes.push(`${images.length - taking.length} left out: the slider holds up to ${MAX_SLIDES} images.`);
    }
    if (wrongType) notes.push(`${wrongType} skipped: not a JPEG, PNG or WebP image.`);
    notify(notes.join(' '));
  }

  q('[data-action="choose-images"]').addEventListener('click', () => filesInput.click());
  filesInput.addEventListener('change', () => {
    const files = Array.from(filesInput.files ?? []);
    filesInput.value = '';
    if (files.length) void run(() => addFiles(files));
  });

  dropZone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropZone.dataset.over = 'yes';
  });
  dropZone.addEventListener('dragleave', () => delete dropZone.dataset.over);
  dropZone.addEventListener('drop', (event) => {
    event.preventDefault();
    delete dropZone.dataset.over;
    const transfer = event.dataTransfer;
    if (!transfer) return;
    void run(async () => addFiles(await filesFromDrop(transfer)));
  });
}
