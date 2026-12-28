// Phone, map and social media rules shared by the website and the editor.
// Nothing here reads the database. The same limits are checks on
// public.site_details (SG-20261228-01), so change both together.

export interface Social {
  /** The column in public.site_details. */
  column: 'facebook_url' | 'instagram_url' | 'linkedin_url' | 'youtube_url' | 'tiktok_url' | 'x_url';
  label: string;
  hosts: string[];
}

export const SOCIALS: Social[] = [
  { column: 'facebook_url', label: 'Facebook', hosts: ['facebook.com', 'fb.com'] },
  { column: 'instagram_url', label: 'Instagram', hosts: ['instagram.com'] },
  { column: 'linkedin_url', label: 'LinkedIn', hosts: ['linkedin.com'] },
  { column: 'youtube_url', label: 'YouTube', hosts: ['youtube.com', 'youtu.be'] },
  { column: 'tiktok_url', label: 'TikTok', hosts: ['tiktok.com'] },
  { column: 'x_url', label: 'X (Twitter)', hosts: ['x.com', 'twitter.com'] },
];

/**
 * A pasted social media address, tidied to https://. Null when it is not a page
 * on that network, so a link on the website always goes where its name says.
 */
export function socialUrl(social: Social, value: string): string | null {
  const text = value.trim();
  if (!text || /[\s"'<>\\]/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const known = social.hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  if (!known || (url.pathname === '/' && !url.search)) return null;
  url.protocol = 'https:';
  return url.href;
}

/** "(01992) 443-161" becomes "01992 443161". Null when it is not a phone number. */
export function tidyPhone(value: string): string | null {
  const text = value
    .trim()
    .replace(/\(0\)/g, ' ')
    .replace(/-/g, '')
    .replace(/[().\s]+/g, ' ')
    .trim();
  const digits = text.replace(/\D/g, '').length;
  return /^\+?[0-9][0-9 ]*[0-9]$/.test(text) && digits >= 10 && digits <= 15 ? text : null;
}

/** The number as a phone dials it: 01992 443161 becomes +441992443161. */
export function phoneHref(display: string): string {
  const digits = display.replace(/\D/g, '');
  if (display.trim().startsWith('+')) return `+${digits}`;
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;
  return digits.startsWith('0') ? `+44${digits.slice(1)}` : digits;
}

/** "en110de" becomes "EN11 0DE". Null when it is not a UK postcode. */
export function tidyPostcode(value: string): string | null {
  const text = value.toUpperCase().replace(/\s+/g, '');
  return /^[A-Z]{1,2}[0-9][0-9A-Z]?[0-9][A-Z]{2}$/.test(text) ? `${text.slice(0, -3)} ${text.slice(-3)}` : null;
}

export interface MapPlace {
  street: string;
  town: string;
  postcode: string;
  /** What to look up instead of the address, if the pin lands in the wrong place. */
  search?: string | null;
}

export function mapLinks(name: string, place: MapPlace): { mapsUrl: string; mapsEmbedUrl: string } {
  const address = `${place.street}, ${place.town} ${place.postcode}`;
  const search = place.search?.trim();
  return {
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(search || `${name}, ${address}`)}`,
    mapsEmbedUrl: `https://www.google.com/maps?q=${encodeURIComponent(search || address)}&output=embed`,
  };
}
