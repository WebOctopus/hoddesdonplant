// The shared Photos library (public.hire_media, migration SG-20261211-05).
// Used by the Photos page and by the equipment editor. Every photo keeps the
// file name it was uploaded with, so spreadsheets and "Match by file name" can
// find it. Names are unique, ignoring capital letters; the database enforces it.

import { Problem, type Admin } from './admin-core';

export const MEDIA_BUCKET = 'hire-images';
export const MEDIA_COLUMNS = 'id, path, file_name, alt, created_at, updated_at';
export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const NAME_MAX = 200;

export interface MediaRow {
  id: string;
  path: string;
  file_name: string;
  alt: string | null;
  created_at: string;
  updated_at: string;
}

export interface UsedBy {
  id: string;
  title: string;
}

/** The address visitors load the photo from. */
export function mediaUrl(admin: Admin, path: string): string {
  return admin.supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function fetchLibrary(admin: Admin): Promise<MediaRow[]> {
  const { data, error } = await admin.supabase
    .from('hire_media')
    .select(MEDIA_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(2000);
  if (error) throw error;
  return (data ?? []) as MediaRow[];
}

/** Lower case, for comparing names the way the database does. */
export const nameKey = (name: string) => name.trim().toLowerCase();

/** The name without its extension, lower case: "KX016-Front.JPG" -> "kx016-front". */
export function stem(name: string): string {
  return nameKey(name).replace(/\.[a-z0-9]{1,5}$/, '');
}

/**
 * A file name the library accepts: no "/" or "|" (the spreadsheet separator),
 * no line breaks or other control characters, at most 200 characters.
 */
export function cleanFileName(name: string): string {
  const cleaned = name
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[/|\\]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= NAME_MAX) return cleaned || 'photo.jpg';
  const ext = cleaned.match(/\.[A-Za-z0-9]{1,5}$/)?.[0] ?? '';
  return cleaned.slice(0, NAME_MAX - ext.length).trimEnd() + ext;
}

/** Checks a name typed into the library. Returns a message, or null when it is fine. */
export function nameProblem(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'A photo needs a name.';
  if (trimmed.length > NAME_MAX) return `Photo names can be up to ${NAME_MAX} characters.`;
  if (/[/|\\]/.test(trimmed)) return 'Photo names cannot contain /, \\ or |.';
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return 'Photo names cannot contain line breaks.';
  return null;
}

/** "digger.jpg" -> "digger (2).jpg", "digger (3).jpg" ... the first one not taken. */
export function freeName(name: string, taken: Set<string>): string {
  if (!taken.has(nameKey(name))) return name;
  const ext = name.match(/\.[A-Za-z0-9]{1,5}$/)?.[0] ?? '';
  const base = name.slice(0, name.length - ext.length);
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base} (${n})${ext}`;
    if (!taken.has(nameKey(candidate))) return candidate;
  }
  throw new Problem('Could not find a free name for that photo. Rename it and try again.');
}

export type AddResult =
  | { added: MediaRow; url: string }
  | { skipped: 'duplicate' | 'type'; name: string };

/**
 * Uploads one photo and lists it in the library.
 * When the name is taken: "skip" leaves it out, "rename" adds " (2)" to the name.
 * `taken` holds the lower-case names already in the library and is updated.
 */
export async function addToLibrary(
  admin: Admin,
  file: File,
  taken: Set<string>,
  onDuplicate: 'skip' | 'rename',
): Promise<AddResult> {
  const original = cleanFileName(file.name);
  if (!ACCEPTED_TYPES.includes(file.type)) return { skipped: 'type', name: original };
  if (taken.has(nameKey(original)) && onDuplicate === 'skip') return { skipped: 'duplicate', name: original };
  const fileName = freeName(original, taken);

  const { path, url } = await admin.uploadImageWithPath(MEDIA_BUCKET, file);
  const { data, error } = await admin.supabase
    .from('hire_media')
    .insert({ path, file_name: fileName, alt: null })
    .select(MEDIA_COLUMNS)
    .single();
  if (error) {
    // Do not leave a file behind that the library does not know about.
    await admin.supabase.storage.from(MEDIA_BUCKET).remove([path]);
    if (error.code === '23505') {
      if (onDuplicate === 'skip') return { skipped: 'duplicate', name: fileName };
      throw new Problem(`Someone else added a photo called "${fileName}" just now. Try again.`);
    }
    throw error;
  }
  taken.add(nameKey(fileName));
  return { added: data as MediaRow, url };
}

/** Which equipment uses each photo, keyed by the photo's address. */
export async function fetchUsage(admin: Admin): Promise<Map<string, UsedBy[]>> {
  const { data, error } = await admin.supabase.from('hire_products').select('id, title, images').limit(2000);
  if (error) throw error;
  const usage = new Map<string, UsedBy[]>();
  for (const row of (data ?? []) as { id: string; title: string; images: unknown }[]) {
    if (!Array.isArray(row.images)) continue;
    for (const image of row.images as { url?: unknown }[]) {
      if (typeof image?.url !== 'string') continue;
      const list = usage.get(image.url) ?? [];
      if (!list.some((u) => u.id === row.id)) list.push({ id: row.id, title: row.title });
      usage.set(image.url, list);
    }
  }
  return usage;
}

/**
 * Reads every file out of a drop: loose files and whole folders (with their
 * sub-folders), in the order the browser gives them.
 */
export async function filesFromDrop(transfer: DataTransfer): Promise<File[]> {
  const entries = Array.from(transfer.items ?? [])
    .map((item) => (item.kind === 'file' ? item.webkitGetAsEntry?.() : null))
    .filter((entry): entry is FileSystemEntry => Boolean(entry));
  if (!entries.length) return Array.from(transfer.files ?? []);

  const files: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      files.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)));
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // readEntries returns the folder in batches until it returns an empty one.
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        for (const child of batch) await walk(child);
      }
    }
  };
  for (const entry of entries) await walk(entry);
  return files;
}
