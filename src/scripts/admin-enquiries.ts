// The Enquiries section at /admin/enquiries: every enquiry and booking request
// sent through the website, saved by src/pages/api/enquiry.ts. Editors set a
// status and keep notes; they cannot change what the customer sent.
//
// Everything in these rows was typed by visitors, so it is only ever shown as
// text (textContent), never as HTML, and links are built only from checked values.
// What an editor may do is enforced by row level security (SG-20261214-01).
//
// Web addresses: /admin/enquiries (all), #bookings, #general, #id=<enquiry id>.

import { formatDateTime, startAdmin, type Admin } from './admin-core';
import { site } from '../config/site';

type Kind = 'enquiry' | 'booking';
type Status = 'new' | 'contacted' | 'booked' | 'closed';
type Section = 'enquiries' | 'bookings' | 'general';

interface EnquiryRow {
  id: string;
  kind: Kind;
  status: Status;
  name: string;
  phone: string;
  email: string;
  message: string | null;
  subject: string | null;
  equipment: string | null;
  product_id: string | null;
  start_date: string | null;
  hire_length: string | null;
  delivery: string | null;
  job_location: string | null;
  page_path: string | null;
  email_sent: boolean | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

const COLUMNS =
  'id, kind, status, name, phone, email, message, subject, equipment, product_id, start_date, hire_length, delivery, job_location, page_path, email_sent, notes, created_at, updated_at';

const STATUS_LABEL: Record<Status, string> = { new: 'New', contacted: 'Contacted', booked: 'Booked', closed: 'Closed' };
const SECTION_TITLE: Record<Section, string> = {
  enquiries: 'All enquiries',
  bookings: 'Booking requests',
  general: 'General enquiries',
};

let route: (hash: string) => Promise<void> = async () => {};
let section: Section = 'enquiries';
let currentId: string | null = null;

const admin = startAdmin({
  editorViews: ['inbox', 'enquiry'],
  route: (_admin, hash) => route(hash),
  nav: { inbox: () => section, enquiry: () => section },
  hashes: {
    inbox: () => (section === 'enquiries' ? '' : `#${section}`),
    enquiry: () => (currentId ? `#id=${currentId}` : ''),
  },
});

if (admin) start(admin);

function start(admin: Admin): void {
  const { q, notify, run, supabase } = admin;
  const dirty = admin.dirty;

  const inboxEl = q<HTMLUListElement>('[data-inbox]');
  const inboxEmpty = q('[data-inbox-empty]');
  const inboxCount = q('[data-inbox-count]');
  const inboxTitle = q('[data-inbox-title]');
  const filterSelect = q<HTMLSelectElement>('#enquiry-filter');
  const searchInput = q<HTMLInputElement>('#enquiry-search');

  const titleEl = q('[data-enquiry-title]');
  const receivedEl = q('[data-enquiry-received]');
  const failedNote = q('[data-enquiry-email-failed]');
  const callLink = q<HTMLAnchorElement>('[data-enquiry-call]');
  const emailLink = q<HTMLAnchorElement>('[data-enquiry-email]');
  const detailsEl = q<HTMLDListElement>('[data-enquiry-details]');
  const messageWrap = q('[data-enquiry-message-wrap]');
  const messageLabel = q('[data-enquiry-message-label]');
  const messageEl = q('[data-enquiry-message]');
  const form = q<HTMLFormElement>('[data-form="enquiry"]');
  const statusSelect = q<HTMLSelectElement>('#enquiry-status');
  const notesInput = q<HTMLTextAreaElement>('#enquiry-notes');
  const deleteButton = q<HTMLButtonElement>('[data-action="enquiry-delete"]');

  let rows: EnquiryRow[] = [];
  let current: EnquiryRow | null = null;
  let armedTimer: number | undefined;
  // False until the enquiries table exists (SG-20261214-01), so the page can say so plainly.
  let ready = true;

  // ---------- small helpers ----------

  const kindLabel = (row: EnquiryRow) => (row.kind === 'booking' ? 'Booking request' : 'Enquiry');

  function shortDate(iso: string | null): string {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${iso}T12:00:00Z`),
    );
  }

  function longDate(iso: string | null): string {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${iso}T12:00:00Z`));
  }

  /** One line under the name: what it is about. */
  function summary(row: EnquiryRow): string {
    if (row.kind === 'booking') {
      return ['Booking', row.equipment, shortDate(row.start_date)].filter(Boolean).join(' · ');
    }
    const text = (row.subject || row.message || '').replace(/\s+/g, ' ').trim();
    return ['Enquiry', text.length > 70 ? `${text.slice(0, 69)}…` : text].filter(Boolean).join(' · ');
  }

  /** tel: link from the digits typed, or null if it does not look like a phone number. */
  function telHref(phone: string): string | null {
    const cleaned = phone.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
    return cleaned.replace(/\D/g, '').length >= 7 ? `tel:${cleaned}` : null;
  }

  /** mailto: link, only for an address that cannot smuggle in extra headers. */
  function mailHref(row: EnquiryRow): string | null {
    if (!/^[^\s@<>"',;?&%]+@[^\s@<>"',;?&%]+\.[^\s@<>"',;?&%]+$/.test(row.email)) return null;
    const subject = row.kind === 'booking' ? `Your booking request with ${site.name}` : `Your enquiry with ${site.name}`;
    return `mailto:${row.email}?subject=${encodeURIComponent(subject)}`;
  }

  function badge(status: Status): HTMLSpanElement {
    const el = document.createElement('span');
    el.className = 'admin__badge';
    el.dataset.status = status;
    el.textContent = STATUS_LABEL[status] ?? status;
    return el;
  }

  function leave(): boolean {
    if (dirty.value && !window.confirm('You have unsaved changes. Leave without saving?')) return false;
    dirty.value = false;
    return true;
  }

  // ---------- inbox ----------

  async function loadInbox(next: Section = section): Promise<void> {
    const { data, error } = await supabase
      .from('enquiries')
      .select(COLUMNS)
      .order('created_at', { ascending: false })
      .limit(1000);
    // PGRST205 / 42P01: the table is not there yet, so saving has not been switched on.
    ready = !(error && (error.code === 'PGRST205' || error.code === '42P01'));
    if (error && ready) throw error;
    rows = (data ?? []) as EnquiryRow[];
    section = next;
    current = null;
    currentId = null;
    inboxTitle.textContent = SECTION_TITLE[section];
    renderInbox();
    admin.show('inbox');
    void admin.refreshCounts();
  }

  function shown(): EnquiryRow[] {
    const term = searchInput.value.trim().toLowerCase();
    const filter = filterSelect.value;
    return rows
      .filter((r) => section === 'enquiries' || (section === 'bookings' ? r.kind === 'booking' : r.kind === 'enquiry'))
      .filter((r) =>
        filter === 'all' ? true : filter === 'open' ? r.status === 'new' || r.status === 'contacted' : r.status === filter,
      )
      .filter(
        (r) =>
          !term ||
          [r.name, r.email, r.phone, r.equipment, r.subject, r.message, r.job_location]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(term)),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  function renderInbox(): void {
    const list = shown();
    const newCount = list.filter((r) => r.status === 'new').length;
    inboxCount.textContent = list.length
      ? `${list.length} shown${newCount ? `, ${newCount} new` : ''}.`
      : '';
    inboxEmpty.hidden = list.length > 0;
    inboxEmpty.textContent = !ready
      ? 'Saving enquiries is not switched on yet. Until it is, they arrive by email only.'
      : rows.length
        ? 'Nothing matches. Change what the list shows, or clear the search.'
        : 'No enquiries yet. Each one sent through the website will appear here.';
    inboxEl.replaceChildren(
      ...list.map((row) => {
        const item = document.createElement('li');
        if (row.status === 'new') item.classList.add('admin__row--new');
        const name = document.createElement('strong');
        name.textContent = row.name;
        const sub = document.createElement('span');
        sub.className = 'admin__sub';
        sub.textContent = summary(row);
        name.append(sub);
        const when = document.createElement('span');
        when.className = 'small muted';
        when.textContent = formatDateTime(row.created_at);
        const actions = document.createElement('span');
        actions.className = 'btn-row';
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'btn btn--ghost btn--small';
        open.textContent = 'Open';
        open.setAttribute('aria-label', `Open ${kindLabel(row).toLowerCase()} from ${row.name}`);
        open.addEventListener('click', () => void run(() => openEnquiry(row.id)));
        actions.append(open);
        item.append(name, badge(row.status), when, actions);
        return item;
      }),
    );
  }

  filterSelect.addEventListener('change', renderInbox);
  searchInput.addEventListener('input', renderInbox);

  // ---------- one enquiry ----------

  async function openEnquiry(id: string): Promise<void> {
    const { data, error } = await supabase.from('enquiries').select(COLUMNS).eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) {
      await loadInbox();
      notify('That enquiry is no longer here. It may have been deleted.', 'error');
      return;
    }
    current = data as EnquiryRow;
    currentId = current.id;
    fill(current);
    dirty.value = false;
    admin.show('enquiry');
    titleEl.focus();
  }

  function detail(label: string, value: string | Node | null): void {
    if (!value) return;
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    if (typeof value === 'string') dd.textContent = value;
    else dd.append(value);
    detailsEl.append(dt, dd);
  }

  function link(text: string, href: string, newTab = false): HTMLAnchorElement {
    const a = document.createElement('a');
    a.textContent = text;
    a.href = href;
    if (newTab) {
      a.target = '_blank';
      a.rel = 'noopener';
    }
    return a;
  }

  function fill(row: EnquiryRow): void {
    titleEl.textContent = `${kindLabel(row)} from ${row.name}`;
    receivedEl.textContent = `Received ${formatDateTime(row.created_at)}`;
    failedNote.hidden = row.email_sent !== false;

    const tel = telHref(row.phone);
    callLink.hidden = !tel;
    if (tel) {
      callLink.href = tel;
      callLink.textContent = `Call ${row.phone}`;
    }
    const mail = mailHref(row);
    emailLink.hidden = !mail;
    if (mail) {
      emailLink.href = mail;
      emailLink.textContent = `Email ${row.email}`;
    }

    detailsEl.replaceChildren();
    if (row.kind === 'booking') {
      detail(
        'Equipment',
        row.product_id && row.equipment
          ? link(row.equipment, `/admin#product=${encodeURIComponent(row.product_id)}`)
          : row.equipment,
      );
      detail('Start date', longDate(row.start_date));
      detail('How long for', row.hire_length);
      detail('Delivery or collection', row.delivery);
      detail('Job location', row.job_location);
    } else {
      detail('About', row.subject);
    }
    detail('Name', row.name);
    detail('Phone', row.phone);
    detail('Email', row.email);
    detail('Sent from', row.page_path?.startsWith('/') ? link(row.page_path, row.page_path, true) : null);

    messageWrap.hidden = !row.message;
    messageLabel.textContent = row.kind === 'booking' ? 'Anything we should know' : 'Message';
    messageEl.textContent = row.message ?? '';

    statusSelect.value = row.status;
    notesInput.value = row.notes ?? '';
    resetDelete();
  }

  form.addEventListener('input', () => (dirty.value = true));

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!current) return;
    const id = current.id;
    const status = statusSelect.value as Status;
    const notes = notesInput.value.trim();
    if (notes.length > 4000) {
      notify('Notes can be up to 4,000 characters. Shorten them and save again.', 'error');
      return;
    }
    void run(async () => {
      const { data, error } = await supabase
        .from('enquiries')
        .update({ status, notes: notes || null })
        .eq('id', id)
        .select(COLUMNS)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        notify('That enquiry is no longer here. It may have been deleted.', 'error');
        return;
      }
      current = data as EnquiryRow;
      dirty.value = false;
      fill(current);
      notify(`Saved. Status: ${STATUS_LABEL[current.status]}.`);
      void admin.refreshCounts();
    });
  });

  function resetDelete(): void {
    window.clearTimeout(armedTimer);
    delete deleteButton.dataset.armed;
    deleteButton.textContent = 'Delete enquiry';
  }

  deleteButton.addEventListener('click', () => {
    if (!current) return;
    if (deleteButton.dataset.armed !== 'yes') {
      deleteButton.dataset.armed = 'yes';
      deleteButton.textContent = 'Press again to delete for good';
      window.clearTimeout(armedTimer);
      armedTimer = window.setTimeout(resetDelete, 5000);
      return;
    }
    resetDelete();
    const id = current.id;
    void run(async () => {
      const { error } = await supabase.from('enquiries').delete().eq('id', id);
      if (error) throw error;
      dirty.value = false;
      await loadInbox();
      notify('Enquiry deleted.');
    });
  });

  q('[data-action="back"]').addEventListener('click', () => {
    if (leave()) void run(() => loadInbox());
  });

  // ---------- web addresses ----------

  route = async (hash: string): Promise<void> => {
    const one = hash.match(/^#id=([0-9a-f-]{36})$/i);
    if (one) {
      await openEnquiry(one[1]);
      return;
    }
    await loadInbox(hash === '#bookings' ? 'bookings' : hash === '#general' ? 'general' : 'enquiries');
  };
}
