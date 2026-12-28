import type { APIRoute } from 'astro';
import { RESEND_API_KEY, ENQUIRY_TO_EMAIL, ENQUIRY_FROM_EMAIL, SUPABASE_SECRET_KEY } from 'astro:env/server';
import { site } from '../../config/site';
import { getCategory, getProduct, makeAndModel } from '../../lib/catalogue';
import { defaultSite, getSite, type SiteDetails } from '../../lib/site-details';
import {
  addressOf,
  buildConfirmation,
  buildEmail,
  parseSubmission,
  sendWithResend,
  withoutAddresses,
  type Submission,
} from '../../lib/enquiries';
import { enquiryRow, pagePath, recordEmailSent, saveEnquiry, type StoreSettings } from '../../lib/enquiry-store';

// Receives the enquiry form and the "request to book" form. For each one it:
//   1. saves it for the Enquiries section of the editor (when SUPABASE_SECRET_KEY
//      is set and the table exists; see src/lib/enquiry-store.ts),
//   2. emails it to the business through Resend, with a link to it in the editor,
//   3. emails the customer to say it was received.
//
// The forms post here as ordinary HTML forms, so they work without JavaScript.
// The visitor is then redirected:
//   sent or saved   -> /thanks
//   neither         -> /enquiry-not-sent  (asks them to call instead)
// The business has the enquiry if either the email went out or it was saved, so
// either is enough to thank the visitor and send their confirmation.
//
// Netlify stops a request after 10 seconds, so each step has a time limit:
// catalogue check and business details 1s (side by side), saving 2s, email to the business 4s, then recording whether
// that email went out and the confirmation together, 2.5s at most.
export const prerender = false;

const redirect = (path: string) => new Response(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store' } });

/** The equipment (or the category, for a page with none) as the catalogue has it, or null if it cannot be confirmed in time. */
async function checkedEquipment(s: Submission): Promise<{ id: string | null; name: string } | null> {
  if (s.kind !== 'booking' || !s.equipmentCategory) return null;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000));
  try {
    if (!s.equipmentSlug) {
      const category = await Promise.race([getCategory(s.equipmentCategory), timeout]);
      return category ? { id: null, name: category.name } : null;
    }
    const product = await Promise.race([getProduct(s.equipmentCategory, s.equipmentSlug), timeout]);
    if (!product) return null;
    return { id: product.id, name: [product.title, makeAndModel(product)].filter(Boolean).join(' - ') };
  } catch {
    return null;
  }
}

/** The phone number and address for the emails, or the built-in ones if they are slow to load. */
function businessDetails(): Promise<SiteDetails> {
  return Promise.race([getSite(), new Promise<SiteDetails>((resolve) => setTimeout(() => resolve(defaultSite), 1000))]);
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
  const canEmail = Boolean(RESEND_API_KEY && ENQUIRY_FROM_EMAIL && to.length > 0);
  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
  const store: StoreSettings | null =
    supabaseUrl && SUPABASE_SECRET_KEY ? { url: supabaseUrl, secretKey: SUPABASE_SECRET_KEY } : null;

  if (!canEmail) {
    console.error('Enquiry emails are off: RESEND_API_KEY, ENQUIRY_TO_EMAIL and ENQUIRY_FROM_EMAIL must all be set.');
  }
  if (!canEmail && !store) return redirect('/enquiry-not-sent');

  const { submission } = parsed;
  // The address the site is running on, for the logo and links in the emails.
  const origin = new URL(request.url).origin;

  // Use the catalogue's name for the equipment when it can be confirmed.
  const [equipment, business] = await Promise.all([checkedEquipment(submission), businessDetails()]);
  if (equipment) submission.equipment = equipment.name;

  // 1. Save it for the editor.
  let savedId: string | null = null;
  if (store) {
    const saved = await saveEnquiry(
      store,
      enquiryRow(submission, equipment?.id ?? null, pagePath(request.headers.get('referer'), origin)),
    );
    if (saved.ok) {
      savedId = saved.id;
      console.info(`Enquiry saved for the editor, id ${saved.id}.`);
    } else {
      console.error(`Enquiry not saved for the editor: ${withoutAddresses(saved.detail)}`);
    }
  }

  // 2. The enquiry to the business. Replies go to the customer.
  let emailed = false;
  if (canEmail) {
    const result = await sendWithResend(
      { apiKey: RESEND_API_KEY!, to, from: ENQUIRY_FROM_EMAIL!, replyTo: submission.email, timeoutMs: 4000 },
      buildEmail(submission, origin, savedId ? `${origin}/admin/enquiries#id=${savedId}` : null, business),
    );
    if (result.ok) {
      emailed = true;
      // The Resend ID finds the email in Resend's logs. No personal details are logged.
      console.info(`Enquiry sent through Resend, id ${result.id ?? 'not returned'}.`);
    } else {
      console.error(`Enquiry not sent: Resend returned ${result.status}. ${withoutAddresses(result.detail)}`);
    }
  }

  if (!emailed && !savedId) return redirect('/enquiry-not-sent');

  // 3. Record whether the email went out, and confirm to the customer, side by side.
  await Promise.all([
    store && savedId ? recordEmailSent(store, savedId, emailed) : Promise.resolve(),
    canEmail ? confirmToCustomer(submission, origin, equipment?.name ?? null, to[0], business) : Promise.resolve(),
  ]);

  return redirect('/thanks');
};

/** The confirmation to the customer, from the business's name. Replies go to the business. */
async function confirmToCustomer(
  submission: Submission,
  origin: string,
  checkedName: string | null,
  businessAddress: string,
  business: SiteDetails,
): Promise<void> {
  const confirmation = await sendWithResend(
    {
      apiKey: RESEND_API_KEY!,
      to: [submission.email],
      from: `${site.name} <${addressOf(ENQUIRY_FROM_EMAIL!)}>`,
      replyTo: businessAddress,
      timeoutMs: 2500,
    },
    buildConfirmation(submission, origin, checkedName, business),
  );
  if (confirmation.ok) {
    console.info(`Confirmation sent to the customer through Resend, id ${confirmation.id ?? 'not returned'}.`);
  } else {
    console.warn(
      `Confirmation to the customer not sent: Resend returned ${confirmation.status}. ${withoutAddresses(confirmation.detail)}`,
    );
  }
}

// Someone opening the address directly gets sent to the contact page.
export const GET: APIRoute = () => redirect('/contact');
