import type { APIRoute } from 'astro';
import { RESEND_API_KEY, ENQUIRY_TO_EMAIL, ENQUIRY_FROM_EMAIL } from 'astro:env/server';
import { site } from '../../config/site';
import { getProduct, makeAndModel } from '../../lib/catalogue';
import {
  addressOf,
  buildConfirmation,
  buildEmail,
  parseSubmission,
  sendWithResend,
  withoutAddresses,
  type Submission,
} from '../../lib/enquiries';

// Receives the enquiry form and the "request to book" form, emails them to the
// business through Resend, then emails the customer to say they were received.
// Nothing is stored: no database and no CRM.
//
// The forms post here as ordinary HTML forms, so they work without JavaScript.
// The visitor is then redirected:
//   sent            -> /thanks
//   anything wrong  -> /enquiry-not-sent  (asks them to call instead)
// Only the email to the business decides which: if the customer's confirmation
// fails, the business still has the enquiry, so the visitor still sees /thanks.
//
// Netlify stops a request after 10 seconds, so each step has a time limit:
// catalogue check 1.5s, email to the business 5s, confirmation 2.5s.
export const prerender = false;

const redirect = (path: string) => new Response(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store' } });

/** The equipment name as the catalogue has it, or null if it cannot be confirmed in time. */
async function checkedEquipmentName(s: Submission): Promise<string | null> {
  if (s.kind !== 'booking' || !s.equipmentCategory || !s.equipmentSlug) return null;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500));
  try {
    const product = await Promise.race([getProduct(s.equipmentCategory, s.equipmentSlug), timeout]);
    return product ? [product.title, makeAndModel(product)].filter(Boolean).join(' - ') : null;
  } catch {
    return null;
  }
}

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
  // The address the site is running on, for the logo and links in the emails.
  const origin = new URL(request.url).origin;

  // Use the catalogue's name for the equipment when it can be confirmed.
  const checkedEquipment = await checkedEquipmentName(submission);
  if (checkedEquipment) submission.equipment = checkedEquipment;

  // 1. The enquiry to the business. Replies go to the customer.
  const result = await sendWithResend(
    { apiKey: RESEND_API_KEY, to, from: ENQUIRY_FROM_EMAIL, replyTo: submission.email, timeoutMs: 5000 },
    buildEmail(submission, origin),
  );

  if (!result.ok) {
    console.error(`Enquiry not sent: Resend returned ${result.status}. ${withoutAddresses(result.detail)}`);
    return redirect('/enquiry-not-sent');
  }
  // The Resend ID finds the email in Resend's logs. No personal details are logged.
  console.info(`Enquiry sent through Resend, id ${result.id ?? 'not returned'}.`);

  // 2. The confirmation to the customer, from the business's name. Replies go to the business.
  const confirmation = await sendWithResend(
    {
      apiKey: RESEND_API_KEY,
      to: [submission.email],
      from: `${site.name} <${addressOf(ENQUIRY_FROM_EMAIL)}>`,
      replyTo: to[0],
      timeoutMs: 2500,
    },
    buildConfirmation(submission, origin, checkedEquipment),
  );

  if (confirmation.ok) {
    console.info(`Confirmation sent to the customer through Resend, id ${confirmation.id ?? 'not returned'}.`);
  } else {
    console.warn(
      `Confirmation to the customer not sent: Resend returned ${confirmation.status}. ${withoutAddresses(confirmation.detail)}`,
    );
  }

  return redirect('/thanks');
};

// Someone opening the address directly gets sent to the contact page.
export const GET: APIRoute = () => redirect('/contact');
