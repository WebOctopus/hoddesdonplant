// The details the client changes at /admin/about (public.site_details,
// SG-20261228-01): the About us text, phone numbers, address, map and social
// media. getSite() lays them over src/config/site.ts, so a page uses
// `const site = await getSite()` and then site.contact, site.address and so on.

import { site as config } from '../config/site';
import { aboutHtml, aboutIntro } from '../data/about';
import { SOCIALS, mapLinks, phoneHref, socialUrl, tidyPhone } from './business';
import { getSupabase } from './supabase';

interface DetailsRow {
  about_intro: string;
  about_html: string;
  phone: string;
  phone_other: string | null;
  phone_other_label: string | null;
  address_street: string;
  address_town: string;
  address_county: string;
  address_postcode: string;
  map_search: string | null;
  facebook_url: string | null;
  instagram_url: string | null;
  linkedin_url: string | null;
  youtube_url: string | null;
  tiktok_url: string | null;
  x_url: string | null;
}

const COLUMNS =
  'about_intro, about_html, phone, phone_other, phone_other_label, address_street, address_town, address_county, address_postcode, map_search, facebook_url, instagram_url, linkedin_url, youtube_url, tiktok_url, x_url';

const fallback: DetailsRow = {
  about_intro: aboutIntro,
  about_html: aboutHtml,
  phone: config.contact.phoneDisplay,
  phone_other: null,
  phone_other_label: null,
  address_street: config.address.street,
  address_town: config.address.town,
  address_county: config.address.county,
  address_postcode: config.address.postcode,
  map_search: null,
  facebook_url: config.social.facebook,
  instagram_url: null,
  linkedin_url: null,
  youtube_url: null,
  tiktok_url: null,
  x_url: null,
};

function build(row: DetailsRow) {
  const address = {
    ...config.address,
    street: row.address_street,
    town: row.address_town,
    county: row.address_county,
    postcode: row.address_postcode,
  };
  const other = row.phone_other ? tidyPhone(row.phone_other) : null;
  return {
    ...config,
    contact: { ...config.contact, phoneDisplay: row.phone, phoneHref: phoneHref(row.phone) },
    /** A second number, shown beside the main one on the About and Contact pages and in the footer. */
    otherPhone: other ? { label: row.phone_other_label || 'Other phone', display: other, href: phoneHref(other) } : null,
    address,
    fullAddress: `${address.street}, ${address.town}, ${address.county}, ${address.postcode}`,
    ...mapLinks(config.name, { ...address, search: row.map_search }),
    /** Only the networks that have been filled in. */
    socials: SOCIALS.flatMap((social) => {
      const href = socialUrl(social, row[social.column] ?? '');
      return href ? [{ label: social.label, href }] : [];
    }),
    about: { intro: row.about_intro, html: row.about_html },
  };
}

export type SiteDetails = ReturnType<typeof build>;

export const defaultSite: SiteDetails = build(fallback);

// Several parts of a page ask for the details, so one read is shared for a few
// seconds. If a read fails, the last good one is used, then the built-in details.
const KEEP_MS = 3000;
let shared: { at: number; value: Promise<SiteDetails> } | null = null;
let lastGood: SiteDetails | null = null;

async function read(): Promise<SiteDetails> {
  const supabase = getSupabase();
  if (!supabase) return defaultSite;
  try {
    const { data, error } = await supabase.from('site_details').select(COLUMNS).eq('id', 1).single();
    if (error) throw error;
    lastGood = build(data as DetailsRow);
  } catch (error) {
    console.error('getSite failed:', (error as { message?: string })?.message ?? 'unknown error');
  }
  return lastGood ?? defaultSite;
}

export function getSite(): Promise<SiteDetails> {
  if (!shared || Date.now() - shared.at > KEEP_MS) shared = { at: Date.now(), value: read() };
  return shared.value;
}
