// Shared by the private editors at /admin (equipment) and /admin/blog.
//
// Both talk to Supabase directly from the browser with the signed-in editor's
// own session. Who may change what is enforced by row level security in the
// database, not by this file: it only handles signing in, status messages,
// image uploads and the rich text box.

import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';

export type Kind = 'info' | 'error';
export type Messages = Partial<Record<string, string>>;

interface ErrorLike {
  code?: string;
  message?: string;
}

/** A problem the editor can fix themselves. Its message is shown as it is. */
export class Problem extends Error {}

export interface Admin {
  scope: HTMLElement;
  supabase: SupabaseClient;
  q<T extends HTMLElement = HTMLElement>(selector: string): T;
  show(view: string): void;
  view(): string | undefined;
  session(): Session | null;
  notify(message: string, kind?: Kind): void;
  run(task: () => Promise<void>, messages?: Messages): Promise<void>;
  uploadImage(bucket: string, file: File): Promise<string>;
  /** Like uploadImage, but also returns where the file sits in the bucket. */
  uploadImageWithPath(bucket: string, file: File): Promise<{ path: string; url: string }>;
  dirty: { value: boolean };
}

interface Options {
  /** The views that belong to this editor. Any other view means "go to the start". */
  editorViews: string[];
  /** Shown when an editor signs in, or when the page is not on one of its own views. */
  home(admin: Admin): Promise<void>;
  /** Wording for database error codes on this page, e.g. a duplicate web address. */
  messages?: Messages;
}

const MAX_IMAGE_WIDTH = 1600;

export function slugify(value: string, max = 80): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '');
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function explain(error: unknown, messages: Messages): string {
  if (error instanceof Problem) return error.message;
  console.error(error);
  const { code, message = '' } = (error ?? {}) as ErrorLike;
  if (code && messages[code]) return messages[code]!;
  if (code === '23505') return 'Something else already uses that web address. Change it and save again.';
  if (code === '23503') return 'That is still in use somewhere else, so it was not changed.';
  if (code === '23514' || code === '22001') {
    return 'One of the boxes is too long or in the wrong format. Check it and save again.';
  }
  if (code === '42501' || /row-level security|permission denied/i.test(message)) {
    return 'This account is not allowed to do that. Sign out and back in. If it still fails, contact your web developer.';
  }
  if (/unsupported image type/i.test(message)) return 'That file type is not supported. Use a JPEG, PNG or WebP image.';
  if (/payload too large|exceeded the maximum|too large/i.test(message)) return 'That image is too large. Try a smaller one.';
  return 'Something went wrong and it was not saved. Check your connection and try again.';
}

async function prepareImage(file: File): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Unsupported image type');
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_WIDTH / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const toBlob = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.82));
  const webp = await toBlob('image/webp');
  if (webp && webp.type === 'image/webp') return webp;
  const jpeg = await toBlob('image/jpeg');
  if (!jpeg) throw new Error('Could not process the image');
  return jpeg;
}

/** Starts the sign-in flow. Returns null when there is no editor on the page. */
export function startAdmin(options: Options): Admin | null {
  const scope = document.querySelector<HTMLElement>('.admin');
  if (!scope) return null;

  const show = (name: string) => {
    scope.querySelectorAll<HTMLElement>('[data-view]').forEach((view) => {
      view.hidden = view.dataset.view !== name;
    });
    // A message about the screen being left no longer applies.
    if (scope.dataset.current !== name) scope.querySelector<HTMLElement>('p[data-status]')!.hidden = true;
    scope.dataset.current = name;
  };

  const url = import.meta.env.PUBLIC_SUPABASE_URL;
  const key = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    show('setup');
    return null;
  }

  const supabase = createClient(url, key);
  const q = <T extends HTMLElement = HTMLElement>(selector: string) => scope.querySelector<T>(selector)!;
  const statusEl = q('p[data-status]');
  const emailEl = q('[data-user-email]');

  let session: Session | null = null;
  let recovering = false;
  let busy = false;
  let statusTimer: number | undefined;
  const dirty = { value: false };

  function notify(message: string, kind: Kind = 'info'): void {
    statusEl.textContent = message;
    statusEl.dataset.kind = kind;
    statusEl.hidden = false;
    window.clearTimeout(statusTimer);
    if (kind === 'info') statusTimer = window.setTimeout(() => (statusEl.hidden = true), 7000);
  }

  async function run(task: () => Promise<void>, messages: Messages = {}): Promise<void> {
    if (busy) return;
    busy = true;
    scope!.setAttribute('aria-busy', 'true');
    try {
      await task();
    } catch (error) {
      notify(explain(error, { ...options.messages, ...messages }), 'error');
    } finally {
      busy = false;
      scope!.removeAttribute('aria-busy');
    }
  }

  async function uploadImage(bucket: string, file: File): Promise<string> {
    return (await uploadImageWithPath(bucket, file)).url;
  }

  async function uploadImageWithPath(bucket: string, file: File): Promise<{ path: string; url: string }> {
    if (!session) throw new Problem('You have been signed out. Sign in again and retry.');
    const blob = await prepareImage(file);
    const extension = blob.type === 'image/webp' ? 'webp' : 'jpg';
    const base = slugify(file.name.replace(/\.[^.]+$/, '')) || 'image';
    // The first folder is the editor's user id. Storage rules only allow uploads there.
    const path = `${session.user.id}/${Date.now()}-${base}.${extension}`;
    const { error } = await supabase.storage
      .from(bucket)
      .upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
    if (error) throw error;
    return { path, url: supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl };
  }

  const admin: Admin = {
    scope,
    supabase,
    q,
    show,
    view: () => scope.dataset.current,
    session: () => session,
    notify,
    run,
    uploadImage,
    uploadImageWithPath,
    dirty,
  };

  // ---------- signing in ----------

  const isEditor = (s: Session | null) => s?.user.app_metadata?.role === 'editor';

  supabase.auth.onAuthStateChange((event, nextSession) => {
    // Deferred so no other Supabase call runs inside the auth callback.
    window.setTimeout(() => void handleAuth(event, nextSession), 0);
  });

  async function handleAuth(event: string, nextSession: Session | null): Promise<void> {
    session = nextSession;
    scope!.querySelectorAll<HTMLElement>('[data-signed-in]').forEach((el) => (el.hidden = !session));
    emailEl.textContent = session?.user.email ?? '';

    if (event === 'PASSWORD_RECOVERY') {
      recovering = true;
      show('recover');
      return;
    }
    if (!session) {
      show('login');
      return;
    }
    if (recovering) return;
    if (!isEditor(session)) {
      show('denied');
      return;
    }
    if (!options.editorViews.includes(scope!.dataset.current ?? '')) await run(() => options.home(admin));
  }

  q<HTMLFormElement>('[data-form="login"]').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const data = new FormData(form);
    void run(async () => {
      const { error } = await supabase.auth.signInWithPassword({
        email: String(data.get('email') ?? '').trim(),
        password: String(data.get('password') ?? ''),
      });
      if (error) {
        notify('That email address and password did not match. Try again.', 'error');
        return;
      }
      statusEl.hidden = true;
      form.reset();
    });
  });

  q('[data-action="forgot"]').addEventListener('click', () => {
    const email = q<HTMLInputElement>('#login-email').value.trim();
    if (!email) {
      notify('Enter your email address first, then press the reset button.', 'error');
      return;
    }
    void run(async () => {
      await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}${window.location.pathname}`,
      });
      notify('If that address has an account, a reset link is on its way.');
    });
  });

  q<HTMLFormElement>('[data-form="recover"]').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const password = String(new FormData(form).get('password') ?? '');
    void run(async () => {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        notify('That password was not accepted. Use at least 10 characters.', 'error');
        return;
      }
      recovering = false;
      form.reset();
      if (isEditor(session)) await options.home(admin);
      else show('denied');
      notify('Password saved.');
    });
  });

  q('[data-action="sign-out"]').addEventListener('click', () => {
    if (dirty.value && !window.confirm('You have unsaved changes. Sign out without saving?')) return;
    dirty.value = false;
    void supabase.auth.signOut();
  });

  // Leaving for the other editor, or closing the tab, with unsaved changes.
  scope.querySelectorAll<HTMLAnchorElement>('[data-admin-nav] a').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (dirty.value && !window.confirm('You have unsaved changes. Leave without saving?')) event.preventDefault();
      else dirty.value = false;
    });
  });

  window.addEventListener('beforeunload', (event) => {
    if (dirty.value) event.preventDefault();
  });

  return admin;
}

// ---------- rich text box (equipment descriptions) ----------

/** What the description box allows: a heading size, bold, italic, lists and links. */
function richTextExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [3] },
      blockquote: false,
      codeBlock: false,
      code: false,
      horizontalRule: false,
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
    }),
  ];
}

let normaliser: Editor | null = null;

/**
 * Returns the HTML the description box would save for `html`: anything it does
 * not allow is dropped. An empty description comes back as ''. Used by the
 * spreadsheet import, so an imported description matches one typed in.
 */
export function normaliseRichText(html: string): string {
  normaliser ??= new Editor({ element: null, extensions: richTextExtensions(), content: '' });
  normaliser.commands.setContent(html || '', { emitUpdate: false });
  return normaliser.getText().trim() ? normaliser.getHTML() : '';
}

export interface RichText {
  setHtml(html: string): void;
  html(): string;
  isEmpty(): boolean;
}

/**
 * A small editor with bold, italic, lists, a heading and links.
 * `root` holds a [data-rt-toolbar], a [data-rt-link] panel and a [data-rt-body].
 */
export function createRichText(admin: Admin, root: HTMLElement, onChange: () => void): RichText {
  const body = root.querySelector<HTMLElement>('[data-rt-body]')!;
  const linkPanel = root.querySelector<HTMLElement>('[data-rt-link]')!;
  const linkInput = linkPanel.querySelector<HTMLInputElement>('input')!;
  let filling = false;

  const editor = new Editor({
    element: body,
    extensions: richTextExtensions(),
    content: '',
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': body.getAttribute('aria-labelledby') ?? '',
      },
    },
    onUpdate: () => {
      if (!filling) onChange();
    },
    onTransaction: refresh,
  });

  const state: Record<string, () => boolean> = {
    heading: () => editor.isActive('heading', { level: 3 }),
    bold: () => editor.isActive('bold'),
    italic: () => editor.isActive('italic'),
    bullet: () => editor.isActive('bulletList'),
    ordered: () => editor.isActive('orderedList'),
    link: () => editor.isActive('link'),
  };

  function refresh(): void {
    root.querySelectorAll<HTMLButtonElement>('[data-rt-cmd]').forEach((button) => {
      const check = state[button.dataset.rtCmd ?? ''];
      if (check) button.setAttribute('aria-pressed', String(check()));
    });
  }

  root.querySelectorAll<HTMLButtonElement>('[data-rt-cmd]').forEach((button) => {
    // Keep the cursor in the text while a button is pressed, so typing carries on where it was.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      const chain = editor.chain().focus();
      switch (button.dataset.rtCmd) {
        case 'heading':
          chain.toggleHeading({ level: 3 }).run();
          break;
        case 'bold':
          chain.toggleBold().run();
          break;
        case 'italic':
          chain.toggleItalic().run();
          break;
        case 'bullet':
          chain.toggleBulletList().run();
          break;
        case 'ordered':
          chain.toggleOrderedList().run();
          break;
        case 'undo':
          chain.undo().run();
          break;
        case 'redo':
          chain.redo().run();
          break;
        case 'link':
          if (editor.state.selection.empty && !editor.isActive('link')) {
            admin.notify('Select the words you want to turn into a link first.', 'error');
            break;
          }
          linkInput.value = (editor.getAttributes('link').href as string | undefined) ?? '';
          linkPanel.hidden = false;
          linkInput.focus();
          break;
      }
    });
  });

  linkPanel.querySelector('[data-rt-action="apply"]')!.addEventListener('click', () => {
    let href = linkInput.value.trim();
    if (!href) return;
    if (!/^(https?:\/\/|mailto:|tel:|\/)/i.test(href)) href = `https://${href}`;
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    linkPanel.hidden = true;
  });

  linkPanel.querySelector('[data-rt-action="remove"]')!.addEventListener('click', () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    linkPanel.hidden = true;
  });

  linkInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      linkPanel.querySelector<HTMLButtonElement>('[data-rt-action="apply"]')!.click();
    }
  });

  return {
    setHtml(html: string) {
      filling = true;
      editor.commands.setContent(html || '');
      linkPanel.hidden = true;
      filling = false;
    },
    html: () => editor.getHTML(),
    isEmpty: () => !editor.getText().trim(),
  };
}
