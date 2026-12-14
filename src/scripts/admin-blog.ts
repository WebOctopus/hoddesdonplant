// The private blog editor at /admin/blog.
// It talks to Supabase directly from the browser using the signed-in editor's
// own session. What an editor may do is enforced by row level security in the
// database, not by this file. Signing in and image uploads live in admin-core.ts.

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import { site } from '../config/site';
import { formatDateTime, slugify, startAdmin, type Admin } from './admin-core';

interface PostRow {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content_html: string;
  cover_image_url: string | null;
  cover_image_alt: string | null;
  category_id: string | null;
  status: 'draft' | 'published';
  published_at: string | null;
  updated_at: string | null;
  seo_title: string | null;
  seo_description: string | null;
  author_name: string | null;
}

interface CategoryRow {
  id: string;
  slug: string;
  name: string;
}

const BUCKET = 'blog-images';
const POST_COLUMNS =
  'id, slug, title, excerpt, content_html, cover_image_url, cover_image_alt, category_id, status, published_at, updated_at, seo_title, seo_description, author_name';

// Filled in by start(); startAdmin() calls it once an editor is signed in, and
// when a menu link or Back opens a view on this page.
let route: (hash: string) => Promise<void> = async () => {};
// True while the editor holds an article not saved yet ("Write an article").
let writingNew = false;

const admin = startAdmin({
  editorViews: ['list', 'editor'],
  route: (_admin, hash) => route(hash),
  nav: { list: 'articles', editor: () => (writingNew ? 'new-article' : 'articles') },
  hashes: { list: '', editor: () => (writingNew ? '#new' : '') },
  messages: { '23505': 'Another article already uses that web address. Change it and save again.' },
});

if (admin) start(admin);

function start(admin: Admin): void {
  const { scope, q, notify, run, supabase } = admin;

  const listEl = q<HTMLUListElement>('[data-list]');
  const listEmptyEl = q('[data-list-empty]');
  const postForm = q<HTMLFormElement>('[data-form="post"]');
  const postStateEl = q('[data-post-state]');
  const viewLink = q<HTMLAnchorElement>('[data-view-link]');
  const categorySelect = q<HTMLSelectElement>('#post-category');
  const coverPreview = q<HTMLImageElement>('[data-cover-preview]');
  const coverInput = q<HTMLInputElement>('[data-file="cover"]');
  const bodyFileInput = q<HTMLInputElement>('[data-file="body"]');
  const linkPanel = q('[data-inline="link"]');
  const imagePanel = q('[data-inline="image"]');
  const tablePanel = q('[data-inline="table"]');
  const linkUrlInput = q<HTMLInputElement>('#link-url');
  const imageAltInput = q<HTMLInputElement>('#image-alt');
  const publishButton = q<HTMLButtonElement>('[data-action="publish"]');
  const draftButton = q<HTMLButtonElement>('[data-action="save-draft"]');
  const unpublishButton = q<HTMLButtonElement>('[data-action="unpublish"]');
  const deleteButton = q<HTMLButtonElement>('[data-action="delete"]');
  const removeCoverButton = q<HTMLButtonElement>('[data-action="remove-cover"]');

  const field = <T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(name: string) =>
    postForm.elements.namedItem(name) as T;

  let editor: Editor | null = null;
  let current: PostRow | null = null;
  let categories: CategoryRow[] = [];
  let coverUrl: string | null = null;
  let pendingImage: File | null = null;
  let filling = false;
  let slugTouched = false;
  let deleteArmedTimer: number | undefined;

  // ---------- article list ----------

  route = async (hash: string): Promise<void> => {
    if (hash === '#new') await openEditor(null);
    else await loadList();
  };

  async function loadList(): Promise<void> {
    admin.show('list');
    const { data, error } = await supabase
      .from('blog_posts')
      .select('id, slug, title, status, published_at, updated_at')
      .order('updated_at', { ascending: false });
    if (error) throw error;

    const rows = (data ?? []) as Pick<PostRow, 'id' | 'slug' | 'title' | 'status' | 'published_at' | 'updated_at'>[];
    listEmptyEl.hidden = rows.length > 0;
    listEl.replaceChildren(
      ...rows.map((row) => {
        const item = document.createElement('li');

        const title = document.createElement('strong');
        title.textContent = row.title || 'Untitled';

        const badge = document.createElement('span');
        badge.className = 'admin__badge';
        badge.dataset.status = row.status;
        badge.textContent = row.status === 'published' ? 'Published' : 'Draft';

        const updated = document.createElement('span');
        updated.className = 'small muted';
        updated.textContent = `Updated ${formatDateTime(row.updated_at)}`;

        const actions = document.createElement('span');
        actions.className = 'btn-row';
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'btn btn--ghost btn--small';
        edit.textContent = 'Edit';
        edit.addEventListener('click', () => void run(() => openEditor(row.id)));
        actions.append(edit);

        item.append(title, badge, updated, actions);
        return item;
      }),
    );
  }

  q('[data-action="new"]').addEventListener('click', () => void run(() => openEditor(null)));

  q('[data-action="back"]').addEventListener('click', () => {
    if (admin.dirty.value && !window.confirm('You have unsaved changes. Leave without saving?')) return;
    admin.dirty.value = false;
    void run(loadList);
  });

  // ---------- editor ----------

  function ensureEditor(): Editor {
    if (editor) return editor;
    editor = new Editor({
      element: q('[data-editor]'),
      extensions: [
        StarterKit.configure({
          heading: { levels: [2, 3] },
          link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
        }),
        Image,
        // Tables pasted from documents keep their rows and columns. No dragging to resize.
        TableKit.configure({ table: { resizable: false } }),
      ],
      content: '',
      editorProps: {
        attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': 'body-label' },
      },
      onUpdate: () => {
        if (!filling) admin.dirty.value = true;
      },
      onTransaction: refreshToolbar,
    });
    return editor;
  }

  const toolbarState: Record<string, (e: Editor) => boolean> = {
    table: (e) => e.isActive('table'),
    h2: (e) => e.isActive('heading', { level: 2 }),
    h3: (e) => e.isActive('heading', { level: 3 }),
    bold: (e) => e.isActive('bold'),
    italic: (e) => e.isActive('italic'),
    bullet: (e) => e.isActive('bulletList'),
    ordered: (e) => e.isActive('orderedList'),
    quote: (e) => e.isActive('blockquote'),
    link: (e) => e.isActive('link'),
  };

  function refreshToolbar(): void {
    const e = editor;
    if (!e) return;
    tablePanel.hidden = !e.isActive('table');
    scope.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((button) => {
      const check = toolbarState[button.dataset.cmd ?? ''];
      if (check) button.setAttribute('aria-pressed', String(check(e)));
    });
  }

  scope.querySelectorAll<HTMLButtonElement>('[data-cmd], [data-table]').forEach((button) => {
    // Keep the cursor in the text while a button is pressed, so typing carries on where it was.
    button.addEventListener('mousedown', (event) => event.preventDefault());
  });

  scope.querySelectorAll<HTMLButtonElement>('[data-table]').forEach((button) => {
    button.addEventListener('click', () => {
      const chain = ensureEditor().chain().focus();
      switch (button.dataset.table) {
        case 'add-row':
          chain.addRowAfter().run();
          break;
        case 'add-column':
          chain.addColumnAfter().run();
          break;
        case 'delete-row':
          chain.deleteRow().run();
          break;
        case 'delete-column':
          chain.deleteColumn().run();
          break;
        case 'delete-table':
          chain.deleteTable().run();
          break;
      }
    });
  });

  scope.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((button) => {
    button.addEventListener('click', () => {
      const e = ensureEditor();
      const chain = e.chain().focus();
      switch (button.dataset.cmd) {
        case 'h2':
          chain.toggleHeading({ level: 2 }).run();
          break;
        case 'h3':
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
        case 'quote':
          chain.toggleBlockquote().run();
          break;
        case 'table':
          if (e.isActive('table')) {
            notify('The cursor is already in a table. Use the table buttons below the toolbar to add rows or columns.', 'error');
            break;
          }
          chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
          break;
        case 'undo':
          chain.undo().run();
          break;
        case 'redo':
          chain.redo().run();
          break;
        case 'link':
          if (e.state.selection.empty && !e.isActive('link')) {
            notify('Select the words you want to turn into a link first.', 'error');
            break;
          }
          imagePanel.hidden = true;
          linkUrlInput.value = (e.getAttributes('link').href as string | undefined) ?? '';
          linkPanel.hidden = false;
          linkUrlInput.focus();
          break;
        case 'image':
          bodyFileInput.click();
          break;
      }
    });
  });

  q('[data-action="apply-link"]').addEventListener('click', () => {
    let href = linkUrlInput.value.trim();
    if (!href) return;
    if (!/^(https?:\/\/|mailto:|tel:|\/)/i.test(href)) href = `https://${href}`;
    ensureEditor().chain().focus().extendMarkRange('link').setLink({ href }).run();
    linkPanel.hidden = true;
  });

  q('[data-action="remove-link"]').addEventListener('click', () => {
    ensureEditor().chain().focus().extendMarkRange('link').unsetLink().run();
    linkPanel.hidden = true;
  });

  linkUrlInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      q<HTMLButtonElement>('[data-action="apply-link"]').click();
    }
  });

  // ---------- images ----------


  bodyFileInput.addEventListener('change', () => {
    pendingImage = bodyFileInput.files?.[0] ?? null;
    bodyFileInput.value = '';
    if (!pendingImage) return;
    linkPanel.hidden = true;
    imageAltInput.value = '';
    imagePanel.hidden = false;
    imageAltInput.focus();
  });

  q('[data-action="insert-image"]').addEventListener('click', () => {
    const file = pendingImage;
    if (!file) return;
    void run(async () => {
      notify('Uploading the image.');
      const src = await admin.uploadImage(BUCKET, file);
      ensureEditor().chain().focus().setImage({ src, alt: imageAltInput.value.trim() }).run();
      pendingImage = null;
      imagePanel.hidden = true;
      notify('Image added.');
    });
  });

  q('[data-action="cancel-image"]').addEventListener('click', () => {
    pendingImage = null;
    imagePanel.hidden = true;
  });

  function setCover(next: string | null): void {
    coverUrl = next;
    coverPreview.hidden = !next;
    if (next) coverPreview.src = next;
    else coverPreview.removeAttribute('src');
    removeCoverButton.hidden = !next;
  }

  q('[data-action="choose-cover"]').addEventListener('click', () => coverInput.click());

  coverInput.addEventListener('change', () => {
    const file = coverInput.files?.[0];
    coverInput.value = '';
    if (!file) return;
    void run(async () => {
      notify('Uploading the image.');
      setCover(await admin.uploadImage(BUCKET, file));
      admin.dirty.value = true;
      notify('Cover image added. Save the article to keep it.');
    });
  });

  removeCoverButton.addEventListener('click', () => {
    setCover(null);
    admin.dirty.value = true;
  });

  // ---------- categories ----------

  async function loadCategories(): Promise<void> {
    const { data, error } = await supabase.from('blog_categories').select('id, slug, name').order('name');
    if (error) throw error;
    categories = (data ?? []) as CategoryRow[];
    renderCategories();
  }

  function renderCategories(selected = categorySelect.value): void {
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'No category';
    categorySelect.replaceChildren(
      none,
      ...categories.map((category) => {
        const option = document.createElement('option');
        option.value = category.id;
        option.textContent = category.name;
        return option;
      }),
    );
    categorySelect.value = selected;
  }

  q('[data-action="add-category"]').addEventListener('click', () => {
    const input = q<HTMLInputElement>('#new-category');
    const name = input.value.trim();
    const slug = slugify(name);
    if (!name || !slug) return;
    void run(async () => {
      const { data, error } = await supabase
        .from('blog_categories')
        .insert({ name, slug })
        .select('id, slug, name')
        .single();
      if (error) {
        if (error.code !== '23505') throw error;
        notify('That category already exists.', 'error');
        return;
      }
      const created = data as CategoryRow;
      categories = [...categories, created].sort((a, b) => a.name.localeCompare(b.name));
      renderCategories(created.id);
      input.value = '';
      admin.dirty.value = true;
    });
  });

  // ---------- load and save an article ----------

  async function openEditor(id: string | null): Promise<void> {
    await loadCategories();

    let post: PostRow | null = null;
    if (id) {
      const { data, error } = await supabase.from('blog_posts').select(POST_COLUMNS).eq('id', id).single();
      if (error) throw error;
      post = data as PostRow;
    }

    filling = true;
    current = post;
    writingNew = !post;
    slugTouched = Boolean(post);
    field<HTMLInputElement>('title').value = post?.title ?? '';
    field<HTMLInputElement>('slug').value = post?.slug ?? '';
    field<HTMLTextAreaElement>('excerpt').value = post?.excerpt ?? '';
    field<HTMLInputElement>('cover_image_alt').value = post?.cover_image_alt ?? '';
    field<HTMLInputElement>('author_name').value = post?.author_name ?? site.blogAuthor;
    field<HTMLInputElement>('seo_title').value = post?.seo_title ?? '';
    field<HTMLTextAreaElement>('seo_description').value = post?.seo_description ?? '';
    categorySelect.value = post?.category_id ?? '';
    setCover(post?.cover_image_url ?? null);
    ensureEditor().commands.setContent(post?.content_html ?? '');
    linkPanel.hidden = true;
    imagePanel.hidden = true;
    tablePanel.hidden = true;
    pendingImage = null;
    filling = false;
    admin.dirty.value = false;

    refreshEditorState();
    admin.show('editor');
    field<HTMLInputElement>('title').focus();
  }

  function refreshEditorState(): void {
    const published = current?.status === 'published';
    publishButton.textContent = published ? 'Save changes' : 'Publish';
    draftButton.hidden = published;
    unpublishButton.hidden = !published;
    deleteButton.hidden = !current;
    deleteButton.textContent = 'Delete article';
    deleteButton.dataset.armed = '';

    viewLink.hidden = !published;
    if (published && current) viewLink.href = `/blog/${current.slug}`;

    if (!current) postStateEl.textContent = 'New article, not saved yet';
    else if (published) postStateEl.textContent = `Published ${formatDateTime(current.published_at)}`;
    else postStateEl.textContent = `Draft, last saved ${formatDateTime(current.updated_at)}`;
  }

  postForm.addEventListener('input', (event) => {
    if (filling) return;
    admin.dirty.value = true;
    const target = event.target as HTMLInputElement;
    if (target.name === 'slug') slugTouched = true;
    if (target.name === 'title' && !slugTouched) field<HTMLInputElement>('slug').value = slugify(target.value);
  });

  field<HTMLInputElement>('slug').addEventListener('blur', (event) => {
    const input = event.currentTarget as HTMLInputElement;
    input.value = slugify(input.value);
  });

  postForm.addEventListener('submit', (event) => event.preventDefault());

  async function save(status: 'draft' | 'published'): Promise<void> {
    const e = ensureEditor();
    const title = field<HTMLInputElement>('title').value.trim();
    const slug = slugify(field<HTMLInputElement>('slug').value || title);
    const excerpt = field<HTMLTextAreaElement>('excerpt').value.trim();

    if (!title) {
      notify('Give the article a title before saving.', 'error');
      field<HTMLInputElement>('title').focus();
      return;
    }
    if (!slug) {
      notify('Add a web address for the article.', 'error');
      field<HTMLInputElement>('slug').focus();
      return;
    }
    if (status === 'published') {
      if (!e.getText().trim()) {
        notify('The article is empty. Write something before publishing.', 'error');
        return;
      }
      if (!excerpt) {
        notify('Add a short summary before publishing. Google shows it in search results.', 'error');
        field<HTMLTextAreaElement>('excerpt').focus();
        return;
      }
    }

    const wasPublished = current?.status === 'published';
    const payload = {
      title,
      slug,
      excerpt: excerpt || null,
      content_html: e.getHTML(),
      cover_image_url: coverUrl,
      cover_image_alt: field<HTMLInputElement>('cover_image_alt').value.trim() || null,
      category_id: categorySelect.value || null,
      author_name: field<HTMLInputElement>('author_name').value.trim() || site.blogAuthor,
      seo_title: field<HTMLInputElement>('seo_title').value.trim() || null,
      seo_description: field<HTMLTextAreaElement>('seo_description').value.trim() || null,
      status,
      published_at:
        status === 'published' ? (current?.published_at ?? new Date().toISOString()) : (current?.published_at ?? null),
    };

    const request = current
      ? supabase.from('blog_posts').update(payload).eq('id', current.id).select(POST_COLUMNS).single()
      : supabase.from('blog_posts').insert(payload).select(POST_COLUMNS).single();

    const { data, error } = await request;
    if (error) throw error;

    current = data as PostRow;
    writingNew = false;
    field<HTMLInputElement>('slug').value = current.slug;
    slugTouched = true;
    admin.dirty.value = false;
    refreshEditorState();
    admin.show('editor'); // a new article is now saved: highlight "Articles" and clear #new

    if (status === 'published' && !wasPublished) notify('Published. It can take up to a minute to appear on the website.');
    else if (status === 'published') notify('Changes saved. They can take up to a minute to appear on the website.');
    else if (wasPublished) notify('Unpublished. The article is now a draft and is no longer on the website.');
    else notify('Draft saved.');
  }

  publishButton.addEventListener('click', () => void run(() => save('published')));
  draftButton.addEventListener('click', () => void run(() => save('draft')));
  unpublishButton.addEventListener('click', () => void run(() => save('draft')));

  deleteButton.addEventListener('click', () => {
    if (!current) return;
    if (deleteButton.dataset.armed !== 'yes') {
      deleteButton.dataset.armed = 'yes';
      deleteButton.textContent = 'Press again to delete for good';
      window.clearTimeout(deleteArmedTimer);
      deleteArmedTimer = window.setTimeout(refreshEditorState, 5000);
      return;
    }
    window.clearTimeout(deleteArmedTimer);
    const id = current.id;
    void run(async () => {
      const { error } = await supabase.from('blog_posts').delete().eq('id', id);
      if (error) throw error;
      current = null;
      admin.dirty.value = false;
      await loadList();
      notify('Article deleted.');
    });
  });
}
