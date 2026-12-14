// Reads, checks and formats the two website forms, and sends them by email
// through Resend. Used only by src/pages/api/enquiry.ts, on the server.

export type FormKind = 'enquiry' | 'booking';

export interface Submission {
  kind: FormKind;
  name: string;
  phone: string;
  email: string;
  message: string;
  /** Enquiry form only, for example "Hire in Cheshunt" from a town page. */
  subject: string;
  /** Booking request only. */
  equipment: string;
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

  return { ok: true, submission };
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

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

export function buildEmail(s: Submission, siteName: string): EmailContent {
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
  const messageLabel = s.kind === 'booking' ? 'Anything we should know' : 'Message';
  const footer =
    s.kind === 'booking'
      ? 'This is a request, not a confirmed booking. Reply to this email or call the customer to confirm availability and price.'
      : 'Reply to this email to answer the customer directly.';

  const text = [
    heading,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    ...(s.message ? ['', `${messageLabel}:`, s.message] : []),
    '',
    footer,
    `Sent from the ${siteName} website.`,
  ].join('\n');

  const html =
    `<div style="font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.5; color: #16202b;">` +
    `<h1 style="font-size: 20px; margin: 0 0 16px;">${escapeHtml(heading)}</h1>` +
    `<table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">` +
    rows
      .map(
        ([label, value]) =>
          `<tr><td style="padding: 6px 16px 6px 0; color: #55606c; vertical-align: top;">${escapeHtml(label)}</td>` +
          `<td style="padding: 6px 0; font-weight: bold;">${escapeHtml(value)}</td></tr>`,
      )
      .join('') +
    `</table>` +
    (s.message
      ? `<p style="margin: 20px 0 6px; color: #55606c;">${escapeHtml(messageLabel)}</p>` +
        `<p style="margin: 0; white-space: pre-wrap;">${escapeHtml(s.message)}</p>`
      : '') +
    `<p style="margin: 24px 0 0; color: #55606c; font-size: 13px;">${escapeHtml(footer)}<br>` +
    `Sent from the ${escapeHtml(siteName)} website.</p>` +
    `</div>`;

  return { subject: subject.slice(0, 200), text, html };
}

export interface MailSettings {
  apiKey: string;
  to: string[];
  from: string;
}

export type SendResult = { ok: true; id: string | null } | { ok: false; status: number; detail: string };

// Resend's REST API. No SDK needed for a single call.
export async function sendWithResend(settings: MailSettings, email: EmailContent, replyTo: string): Promise<SendResult> {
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
        reply_to: replyTo,
        subject: email.subject,
        text: email.text,
        html: email.html,
      }),
      signal: AbortSignal.timeout(10000),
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
