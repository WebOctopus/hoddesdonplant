// Saves each enquiry and booking request in public.enquiries, so the team can
// see and follow them up in the editor at /admin/enquiries.
//
// Server only. Used by src/pages/api/enquiry.ts with SUPABASE_SECRET_KEY, a
// Supabase secret key kept in Netlify. Nothing in the browser can add an
// enquiry: the table allows only the server to (SG-20261214-01).
//
// Saving is best effort. If the key is not set, the table does not exist yet,
// or Supabase is slow, the enquiry is still emailed and the visitor is still
// thanked; the reason is written to the function log without personal details.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Submission } from './enquiries';

export interface StoreSettings {
  url: string;
  secretKey: string;
}

export type SaveResult = { ok: true; id: string } | { ok: false; detail: string };

function client(settings: StoreSettings, timeoutMs: number): SupabaseClient {
  return createClient(settings.url, settings.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
    },
  });
}

/** The path of the page the form was sent from, if it was this website. */
export function pagePath(referer: string | null, origin: string): string | null {
  if (!referer) return null;
  try {
    const url = new URL(referer);
    if (url.origin !== origin) return null;
    const path = url.pathname.slice(0, 300);
    return path.startsWith('/') ? path : null;
  } catch {
    return null;
  }
}

const orNull = (value: string) => (value.trim() ? value.trim() : null);

/** The row to save: what the visitor sent, plus the checked equipment and where they sent it from. */
export function enquiryRow(s: Submission, productId: string | null, page: string | null) {
  const booking = s.kind === 'booking';
  return {
    id: crypto.randomUUID(),
    kind: s.kind,
    name: s.name,
    phone: s.phone,
    email: s.email,
    message: orNull(s.message),
    subject: booking ? null : orNull(s.subject),
    equipment: booking ? orNull(s.equipment) : null,
    product_id: booking ? productId : null,
    start_date: booking ? s.startDate : null,
    hire_length: booking ? orNull(s.hireLength) : null,
    delivery: booking && s.delivery && s.delivery !== 'Not asked' ? s.delivery : null,
    job_location: booking ? orNull(s.jobLocation) : null,
    page_path: page,
  };
}

export async function saveEnquiry(settings: StoreSettings, row: ReturnType<typeof enquiryRow>): Promise<SaveResult> {
  try {
    const { error } = await client(settings, 2000).from('enquiries').insert(row);
    if (error) return { ok: false, detail: `${error.code ?? ''} ${error.message}`.trim() };
    return { ok: true, id: row.id };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : 'request failed' };
  }
}

/** Records whether the email to the business went out, so the editor can flag one that did not. */
export async function recordEmailSent(settings: StoreSettings, id: string, sent: boolean): Promise<void> {
  try {
    const { error } = await client(settings, 2000).from('enquiries').update({ email_sent: sent }).eq('id', id);
    if (error) console.warn(`Enquiry saved, but whether its email went out was not recorded: ${error.message}`);
  } catch (error) {
    console.warn(
      `Enquiry saved, but whether its email went out was not recorded: ${error instanceof Error ? error.message : 'request failed'}`,
    );
  }
}
