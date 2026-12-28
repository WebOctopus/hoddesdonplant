// The About us text and contact details at /admin/about. Who may change them is
// enforced by row level security on public.site_details; this file only drives
// the page.

import { site } from '../config/site';
import { SOCIALS, mapLinks, socialUrl, tidyPhone, tidyPostcode } from '../lib/business';
import { Problem, createRichText, formatDateTime, startAdmin, type Admin, type RichText } from './admin-core';

const FIELDS = [
  'about_intro',
  'phone',
  'phone_other',
  'phone_other_label',
  'address_street',
  'address_town',
  'address_county',
  'address_postcode',
  'map_search',
  ...SOCIALS.map((s) => s.column),
];
const COLUMNS = [...FIELDS, 'about_html', 'updated_at'].join(', ');
type Row = Record<string, string | null>;

let route: (hash: string) => Promise<void> = async () => {};
const NOT_READY = 'This section is not switched on yet. Ask your web developer to apply the database change.';

const admin = startAdmin({
  editorViews: ['about'],
  route: (_admin, hash) => route(hash),
  nav: { about: 'about' },
  hashes: { about: '' },
  messages: { '42P01': NOT_READY, PGRST205: NOT_READY },
});

if (admin) start(admin);

function start(admin: Admin): void {
  const { q, notify, run, supabase } = admin;
  const form = q<HTMLFormElement>('[data-form="details"]');
  const savedAt = q('[data-saved-at]');
  const mapPreview = q('[data-map-preview]');
  let story: RichText | null = null;

  const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;
  const text = (name: string) => input(name).value.trim();
  const markDirty = () => {
    admin.dirty.value = true;
  };

  function fill(row: Row): void {
    for (const name of FIELDS) input(name).value = row[name] ?? '';
    story ??= createRichText(admin, q('[data-rich-text]'), markDirty);
    story.setHtml(row.about_html ?? '');
    savedAt.textContent = `Last saved ${formatDateTime(row.updated_at)}`;
    admin.dirty.value = false;
  }

  route = async () => {
    const { data, error } = await supabase.from('site_details').select(COLUMNS).eq('id', 1).single();
    if (error) throw error;
    fill(data as unknown as Row);
    mapPreview.hidden = true;
    mapPreview.replaceChildren();
    admin.show('about');
  };

  /** Stops the save, says why and puts the cursor in the box to fix. */
  function stop(name: string, message: string): never {
    input(name).focus();
    throw new Problem(message);
  }

  function required(name: string, message: string): string {
    return text(name) || stop(name, message);
  }

  function readForm(): Row {
    const row: Row = { about_intro: required('about_intro', 'Add an introduction for the About us page.') };
    if (!story || story.isEmpty()) throw new Problem('The About us text is empty. Write something before saving.');
    row.about_html = story.html();

    row.phone =
      tidyPhone(required('phone', 'Add the main phone number.')) ??
      stop('phone', 'The main phone number does not look right. Check it and save again.');
    const other = text('phone_other');
    row.phone_other = other
      ? (tidyPhone(other) ?? stop('phone_other', 'The second phone number does not look right. Check it and save again.'))
      : null;
    row.phone_other_label = other ? text('phone_other_label') || null : null;

    row.address_street = required('address_street', 'Add the unit and street.');
    row.address_town = required('address_town', 'Add the town.');
    row.address_county = required('address_county', 'Add the county.');
    row.address_postcode =
      tidyPostcode(text('address_postcode')) ?? stop('address_postcode', 'That is not a UK postcode. Check it and save again.');
    row.map_search = text('map_search') || null;

    for (const social of SOCIALS) {
      const value = text(social.column);
      row[social.column] = value
        ? (socialUrl(social, value) ??
          stop(social.column, `That is not the address of a ${social.label} page. It should contain ${social.hosts[0]}/ and your page name.`))
        : null;
    }
    return row;
  }

  form.addEventListener('input', markDirty);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void run(async () => {
      const { data, error } = await supabase.from('site_details').update(readForm()).eq('id', 1).select(COLUMNS).single();
      if (error) throw error;
      fill(data as unknown as Row);
      notify('Saved. The website updates within about a minute.');
    });
  });

  // Uses what is typed now, so the pin can be checked before saving.
  q('[data-action="preview-map"]').addEventListener('click', () => {
    const { mapsEmbedUrl } = mapLinks(site.name, {
      street: text('address_street'),
      town: text('address_town'),
      postcode: text('address_postcode'),
      search: text('map_search'),
    });
    const frame = document.createElement('iframe');
    frame.src = mapsEmbedUrl;
    frame.title = 'Map preview';
    mapPreview.replaceChildren(frame);
    mapPreview.hidden = false;
  });
}
