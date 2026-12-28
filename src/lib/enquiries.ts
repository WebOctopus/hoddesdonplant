// Reads, checks and formats the two website forms, and sends them by email
// through Resend. Used only by src/pages/api/enquiry.ts, on the server.
//
// Two emails go out for each form: the enquiry to the business, and a short
// confirmation to the customer. Anyone can type any email address into the
// form, so the confirmation must never repeat what the visitor typed: only a
// first name that is plain letters, the start date, a hire length from the
// form's own list, and the equipment name read back from the catalogue.
// Otherwise the form could be used to send anyone a message of a stranger's
// choosing.

import { renderEmail, renderText } from './email-layout';
import { site } from '../config/site';
import { defaultSite, type SiteDetails } from './site-details';

export type FormKind = 'enquiry' | 'booking';

/** The choices in the booking form's "How long for" list. */
export const HIRE_LENGTHS = ['1 day', 'Weekend', '2 to 4 days', '1 week', 'Longer than a week'] as const;

export interface Submission {
  kind: FormKind;
  name: string;
  phone: string;
  email: string;
  message: string;
  /** Enquiry form only, for example "Hire in Cheshunt" from a town page. */
  subject: string;
  /** Booking request only. As posted by the form; see equipmentCategory and equipmentSlug. */
  equipment: string;
  /** Booking request only: where the equipment page is, so the name can be checked against the catalogue. */
  equipmentCategory: string;
  equipmentSlug: string;
  startDate: string;
  hireLength: string;
  delivery: string;
  jobLocation: string;
}

export type ParseResult =
  | { ok: true; submission: Submission }
  | { ok: false; reason: 'spam' | 'invalid'; detail: string };

const LIMITS = {
  name: 120,
  phone: 40,
  email: 200,
  message: 4000,
  subject: 160,
  equipment: 200,
  startDate: 10,
  hireLength: 40,
  delivery: 60,
  jobLocation: 120,
} as const;

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function field(data: FormData, key: string, max: number, singleLine = true): string {
  const raw = data.get(key);
  let value = typeof raw === 'string' ? raw : '';
  // Single-line fields never keep line breaks, so nothing typed into the form
  // can add a second line to the email subject or headers.
  value = singleLine ? value.replace(/[\r\n\t]+/g, ' ') : value.replace(/\r\n?/g, '\n');
  return value.trim().slice(0, max);
}

export function parseSubmission(data: FormData): ParseResult {
  // Honeypot: a field people cannot see. Anything in it means a bot filled the form.
  // Its name must not look like anything a browser autofills (company, website,
  // url, address and so on), or a real visitor using autofill is taken for a bot.
  if (field(data, 'leave-blank', 200)) return { ok: false, reason: 'spam', detail: 'honeypot filled' };

  const kindRaw = field(data, 'form', 20);
  if (kindRaw !== 'enquiry' && kindRaw !== 'booking') return { ok: false, reason: 'invalid', detail: 'unknown form' };

  const submission: Submission = {
    kind: kindRaw,
    name: field(data, 'name', LIMITS.name),
    phone: field(data, 'phone', LIMITS.phone),
    email: field(data, 'email', LIMITS.email),
    message: field(data, 'message', LIMITS.message, false),
    subject: field(data, 'subject', LIMITS.subject),
    equipment: field(data, 'equipment', LIMITS.equipment),
    equipmentCategory: field(data, 'equipment-category', 80),
    equipmentSlug: field(data, 'equipment-slug', 120),
    startDate: field(data, 'start-date', LIMITS.startDate),
    hireLength: field(data, 'hire-length', LIMITS.hireLength),
    delivery: field(data, 'delivery', LIMITS.delivery),
    jobLocation: field(data, 'job-location', LIMITS.jobLocation),
  };

  if (!submission.name) return { ok: false, reason: 'invalid', detail: 'name missing' };
  if (!submission.phone) return { ok: false, reason: 'invalid', detail: 'phone missing' };
  if (!EMAIL.test(submission.email)) return { ok: false, reason: 'invalid', detail: 'email not valid' };

  if (submission.kind === 'enquiry') {
    if (!submission.message) return { ok: false, reason: 'invalid', detail: 'message missing' };
  } else {
    if (!submission.equipment) return { ok: false, reason: 'invalid', detail: 'equipment missing' };
    if (!DATE.test(submission.startDate)) return { ok: false, reason: 'invalid', detail: 'start date not valid' };
    if (!submission.hireLength) return { ok: false, reason: 'invalid', detail: 'hire length missing' };
    if (!submission.jobLocation) return { ok: false, reason: 'invalid', detail: 'job location missing' };
  }

  // A category page with no equipment sends its category and no equipment slug.
  // Slugs that are not slugs are ignored rather than rejected: the booking still
  // goes through, the equipment name just is not checked.
  if (!SLUG.test(submission.equipmentCategory) || (submission.equipmentSlug && !SLUG.test(submission.equipmentSlug))) {
    submission.equipmentCategory = '';
    submission.equipmentSlug = '';
  }

  return { ok: true, submission };
}

/**
 * The first word of the name, if it is plain letters (hyphens and apostrophes
 * allowed), with a capital first letter. Anything else, such as a web address
 * typed into the name box, gives null and the email says "Hello" instead.
 */
export function firstName(name: string): string | null {
  const first = name.trim().split(/\s+/)[0] ?? '';
  if (!/^\p{L}[\p{L}'\u2019-]{0,29}$/u.test(first)) return null;
  return first.charAt(0).toLocaleUpperCase('en-GB') + first.slice(1);
}

function formatDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/London',
  }).format(date);
}

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

/** Digits and a leading plus only, for a tel: link. Null if it does not look like a phone number. */
function telHref(phone: string): string | null {
  const cleaned = phone.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  return cleaned.replace(/\D/g, '').length >= 7 ? `tel:${cleaned}` : null;
}

/**
 * The email to the business, with everything the customer typed. editorUrl,
 * when the enquiry was saved, links straight to it in the editor.
 */
export function buildEmail(s: Submission, origin: string, editorUrl: string | null = null, business: SiteDetails = defaultSite): EmailContent {
  const rows: [string, string][] =
    s.kind === 'booking'
      ? [
          ['Equipment', s.equipment],
          ['Start date', formatDate(s.startDate)],
          ['How long for', s.hireLength],
          ...(s.delivery && s.delivery !== 'Not asked' ? ([['Delivery or collection', s.delivery]] as [string, string][]) : []),
          ['Job location', s.jobLocation],
          ['Name', s.name],
          ['Phone', s.phone],
          ['Email', s.email],
        ]
      : [
          ...(s.subject ? ([['About', s.subject]] as [string, string][]) : []),
          ['Name', s.name],
          ['Phone', s.phone],
          ['Email', s.email],
        ];

  const heading = s.kind === 'booking' ? 'Booking request from the website' : 'Enquiry from the website';
  const subject =
    s.kind === 'booking' ? `Booking request: ${s.equipment}, from ${s.name}` : `Website enquiry from ${s.name}`;
  const note = s.message ? { label: s.kind === 'booking' ? 'Anything we should know' : 'Message', text: s.message } : undefined;
  const footer =
    s.kind === 'booking'
      ? 'This is a request, not a confirmed booking. Reply to this email or call the customer to confirm availability and price.'
      : 'Reply to this email to answer the customer directly.';
  const smallPrint = `Sent from the ${site.name} website, which also emails the customer to say it was received.`;
  const tel = telHref(s.phone);

  const html = renderEmail({
    business,
    origin,
    preheader: `${s.name}, ${s.phone}`,
    heading,
    rows,
    note,
    paragraphsAfter: [footer],
    button: tel ? { label: 'Call the customer', href: tel } : undefined,
    link: editorUrl ? { label: 'Open it in the editor to track it', href: editorUrl } : undefined,
    smallPrint,
  });
  const text = renderText({
    business,
    origin,
    heading,
    rows,
    note,
    paragraphsAfter: [footer],
    link: editorUrl ? { label: 'Open it in the editor', href: editorUrl } : undefined,
    smallPrint,
  });

  return { subject: subject.slice(0, 200), text, html };
}

/**
 * The confirmation to the customer. Contains nothing the visitor typed except
 * what has been checked: see the note at the top of this file.
 */
export function buildConfirmation(
  s: Submission,
  origin: string,
  checkedEquipment: string | null,
  business: SiteDetails = defaultSite,
): EmailContent {
  const name = firstName(s.name);
  const greeting = name ? `Hi ${name},` : 'Hello,';
  // A non-breaking space keeps the number on one line on phones.
  const phone = business.contact.phoneDisplay.replace(/ /g, '\u00A0');
  const button = { label: `Call ${business.contact.phoneDisplay}`, href: `tel:${business.contact.phoneHref}` };
  const signOff = ['Thanks,', `The team at ${site.name}`];

  if (s.kind === 'booking') {
    const rows: [string, string][] = [
      ...(checkedEquipment ? ([['Equipment', checkedEquipment]] as [string, string][]) : []),
      ['Start date', formatDate(s.startDate)],
      ...((HIRE_LENGTHS as readonly string[]).includes(s.hireLength) ? ([['How long for', s.hireLength]] as [string, string][]) : []),
    ];
    const heading = 'Thanks for your booking request';
    const paragraphs = [
      "We've received your request. We'll check availability and price, then get back to you shortly to confirm.",
    ];
    const paragraphsAfter = [
      "Please note this isn't a confirmed booking yet. Your hire is booked once we've confirmed it with you.",
      `If anything changes or it's urgent, call us on ${phone}.`,
    ];
    const smallPrint = `You're getting this email because this address was used to send a booking request on the ${site.name} website. If that wasn't you, you can ignore it.`;
    return {
      subject: "We've received your booking request",
      html: renderEmail({ business, origin, preheader: paragraphs[0], heading, greeting, paragraphs, rows, paragraphsAfter, button, signOff, smallPrint }),
      text: renderText({ business, origin, heading, greeting, paragraphs, rows, paragraphsAfter, signOff, smallPrint }),
    };
  }

  const heading = 'Thanks for getting in touch';
  const paragraphs = ["We've received your enquiry and one of the team will get back to you shortly."];
  const paragraphsAfter = [`If it's urgent, give us a call on ${phone}.`];
  const smallPrint = `You're getting this email because this address was used to send an enquiry on the ${site.name} website. If that wasn't you, you can ignore it.`;
  return {
    subject: "We've received your enquiry",
    html: renderEmail({ business, origin, preheader: paragraphs[0], heading, greeting, paragraphs, paragraphsAfter, button, signOff, smallPrint }),
    text: renderText({ business, origin, heading, greeting, paragraphs, paragraphsAfter, signOff, smallPrint }),
  };
}

/** The address part of "Name <address>", or the whole value if there are no brackets. */
export function addressOf(from: string): string {
  const match = from.match(/<([^<>\s]+@[^<>\s]+)>\s*$/);
  return (match ? match[1] : from).trim();
}

/** Removes email addresses from text before it goes in the log. */
export function withoutAddresses(text: string): string {
  return text.replace(/[^\s@<>"',;:()]+@[^\s@<>"',;:()]+/g, '[address]');
}

export interface MailSettings {
  apiKey: string;
  to: string[];
  from: string;
  replyTo: string;
  /** Gives up after this long. The whole request must finish inside Netlify's 10 second limit. */
  timeoutMs: number;
}

export type SendResult = { ok: true; id: string | null } | { ok: false; status: number; detail: string };

// Resend's REST API. No SDK needed for a single call.
export async function sendWithResend(settings: MailSettings, email: EmailContent): Promise<SendResult> {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: settings.from,
        to: settings.to,
        reply_to: settings.replyTo,
        subject: email.subject,
        text: email.text,
        html: email.html,
      }),
      signal: AbortSignal.timeout(settings.timeoutMs),
    });

    if (!response.ok) {
      // Resend's error body names the problem (unverified domain, bad key and so on)
      // and never contains the key itself.
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      return { ok: false, status: response.status, detail };
    }

    const body = (await response.json().catch(() => null)) as { id?: string } | null;
    return { ok: true, id: body?.id ?? null };
  } catch (error) {
    return { ok: false, status: 0, detail: error instanceof Error ? error.message : 'request failed' };
  }
}
