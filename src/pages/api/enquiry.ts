import type { APIRoute } from 'astro';
import { RESEND_API_KEY, ENQUIRY_TO_EMAIL, ENQUIRY_FROM_EMAIL } from 'astro:env/server';
import { site } from '../../config/site';
import { buildEmail, parseSubmission, sendWithResend } from '../../lib/enquiries';

// Receives the enquiry form and the "request to book" form, and emails them to
// the client through Resend. Nothing is stored: no database and no CRM.
//
// The forms post here as ordinary HTML forms, so they work without JavaScript.
// The visitor is then redirected:
//   sent            -> /thanks
//   anything wrong  -> /enquiry-not-sent  (asks them to call instead)
export const prerender = false;

const redirect = (path: string) => new Response(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ request }) => {
  let data: FormData;
  try {
    data = await request.formData();
  } catch {
    return redirect('/enquiry-not-sent');
  }

  const parsed = parseSubmission(data);
  if (!parsed.ok) {
    // A bot that filled the hidden field is told it worked, so it does not retry.
    if (parsed.reason === 'spam') {
      console.warn('Enquiry dropped as spam: the hidden field was filled in.');
      return redirect('/thanks');
    }
    console.warn(`Enquiry rejected: ${parsed.detail}`);
    return redirect('/enquiry-not-sent');
  }

  const to = (ENQUIRY_TO_EMAIL ?? '')
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean);

  if (!RESEND_API_KEY || !ENQUIRY_FROM_EMAIL || to.length === 0) {
    console.error('Enquiry not sent: RESEND_API_KEY, ENQUIRY_TO_EMAIL and ENQUIRY_FROM_EMAIL must all be set.');
    return redirect('/enquiry-not-sent');
  }

  const { submission } = parsed;
  const email = buildEmail(submission, site.name);
  const result = await sendWithResend({ apiKey: RESEND_API_KEY, to, from: ENQUIRY_FROM_EMAIL }, email, submission.email);

  if (!result.ok) {
    console.error(`Enquiry not sent: Resend returned ${result.status}. ${result.detail}`);
    return redirect('/enquiry-not-sent');
  }

  // The Resend ID finds the email in Resend's logs. No personal details are logged.
  console.info(`Enquiry sent through Resend, id ${result.id ?? 'not returned'}.`);
  return redirect('/thanks');
};

// Someone opening the address directly gets sent to the contact page.
export const GET: APIRoute = () => redirect('/contact');
