# Hoddesdon Plant Hire

Website for Hoddesdon Plant Hire, a plant and tool hire depot at Unit 21,
Pindar Road, Hoddesdon, EN11 0DE.

Built with Astro, hosted on Netlify, with the hire catalogue and blog held in
Supabase and enquiry emails sent through Resend. Same stack and conventions as
the First Place EMS site, apart from Resend replacing Netlify Forms.

**Status: scaffold.** The structure, templates and data layer are in place. The
branding, the real equipment list, the copy and the Supabase project are not.
See `HANDOVER.md` for exactly what is and is not done.

## Run it locally

```
npm install
npm run dev
```

It runs with no setup. Until the Supabase keys are added, the catalogue shows
the example equipment in `src/data/seed.ts`, the blog shows an empty state and
/admin explains that it is not connected. Until the Resend values are added,
submitting a form lands on the "Sorry, that did not send" page.

## When the branding lands

Everything brand-related is in three places:

| What | Where |
| --- | --- |
| Colours, fonts, corner radius | `src/styles/tokens.css` (the only file that names a colour or font) |
| Logo | `src/components/Logo.astro` (the client's logo, from `public/brand/`), favicons in `public/`; originals and notes in `brand/` |
| Font files | the two `@fontsource-variable` imports at the top of `src/layouts/Base.astro` |

`src/styles/global.css` holds layout and components and reads every colour from
the tokens, so it should not need touching for a rebrand.

## How it is put together

| Part | Where | Notes |
| --- | --- | --- |
| Contact details, hours, launch switch, navigation | `src/config/site.ts` | Edit once, used everywhere. Empty values are hidden on the site |
| Town pages | `src/data/areas.ts` | One entry per page at `/areas/<slug>`. Added to the footer and sitemap automatically |
| Hire catalogue | `src/lib/catalogue.ts`, `src/pages/hire/` | Categories and equipment from Supabase, rendered on demand |
| Example equipment | `src/data/seed.ts` | Only used while Supabase is not connected |
| Enquiry form | `src/components/EnquiryForm.astro` | Posts to `/api/enquiry` |
| Booking request form | `src/components/BookingForm.astro` | Posts to `/api/enquiry`. A request, not a live booking |
| Form handler | `src/pages/api/enquiry.ts`, `src/lib/enquiries.ts` | Checks the submission and emails it through Resend. Nothing is stored |
| Blog pages | `src/pages/blog/` | Rendered on demand from Supabase |
| Equipment editor | `src/pages/admin/index.astro`, `src/scripts/admin-equipment.ts`, `src/scripts/admin-catalogue.ts` | Private, at /admin. Categories and equipment |
| Spreadsheet import and export | `src/scripts/admin-sheets.ts` | "Import and export" in the editor's menu (/admin#import-export). CSV files; every imported change is saved as a draft |
| Photos library | `src/pages/admin/photos.astro`, `src/scripts/admin-photos.ts`, `src/scripts/admin-media.ts`, `src/scripts/admin-match.ts` | Private, at /admin/photos. Shared equipment photos, matched to equipment by file name (web address, or tonnage and words) |
| Blog editor | `src/pages/admin/blog.astro`, `src/scripts/admin-blog.ts` | Private, at /admin/blog |
| Editor menu, sign-in and uploads | `src/components/AdminShell.astro`, `src/scripts/admin-core.ts`, `src/styles/admin.css` | Shared by all the editors. Not indexed. See "The editor's menu" below |
| Structured data | `src/lib/schema.ts` | LocalBusiness, breadcrumbs, Service, BlogPosting |
| Chat assistant | `src/components/ChatWidget.astro` | Empty mount point, switched on in `site.ts` |
| Database | `supabase/migrations/` | Applied migrations. Dry runs and rollbacks sit beside them in `supabase/dryruns/` and `supabase/rollbacks/` |

Fixed pages (about, contact, areas list, legal) are prerendered to static HTML.
Anything that reads from Supabase (home, catalogue, town pages, blog,
`sitemap.xml`, `rss.xml`) is rendered on demand by a Netlify function and cached
at the edge for a minute, so an edit in the admin is live without a rebuild.

## The editor's menu

Every editor page has the same menu down the left, in three groups:

| Group | Item | Address |
| --- | --- | --- |
| Hire catalogue | Equipment | `/admin` |
| | Categories | `/admin#categories` |
| | Import and export | `/admin#import-export` |
| Photos | Photo library | `/admin/photos` |
| | Match by file name | `/admin/photos#match` |
| Blog | Articles | `/admin/blog` |
| | Write an article | `/admin/blog#new` |

The part after `#` names the view, so reloading, bookmarking and the browser's
Back button all work. A link to a view on the page already open switches views
without reloading; unsaved changes are checked first either way. Each editor
script says which menu item to highlight for each of its views (`nav` in its
`startAdmin` call) and which address to show (`hashes`), and opens a view from
an address in its `route` function. A group can be folded away; that is
remembered in the browser. On screens narrower than 960px the menu sits behind
a Menu button.

To add a menu item: add it to `groups` in `AdminShell.astro`, then handle its
address in that page's `route` and map its view in `nav`.

## Enquiry emails (Resend)

Both forms post to `/api/enquiry`, a Netlify function that checks the
submission and sends it as an email through Resend. The visitor's address is
set as the reply-to, so the client just hits reply. Nothing is saved anywhere.

It then sends the customer a short branded confirmation ("Thanks for getting
in touch" or "Thanks for your booking request"), from the business's name and
the address in `ENQUIRY_FROM_EMAIL`, with replies going to the first address in
`ENQUIRY_TO_EMAIL`. Anyone can type any address into the form, so the
confirmation never repeats what was typed: it uses only a first name made of
plain letters (otherwise "Hello"), the start date, a hire length from the
form's own list, and the equipment name read back from the catalogue using the
page's category and slug. Keep it that way, or the form can be used to send
strangers a message of someone else's choosing. If the confirmation fails the
visitor still sees the thanks page, because the business has the enquiry.

Both emails use the layout in `src/lib/email-layout.ts`: the white logo on
brand blue, an orange stripe, and the address and phone in the footer. The
logo is loaded from the site itself, so it shows the netlify.app address until
the domain moves.

Three environment variables, in Netlify and in `.env` for local testing:

| Variable | What it is |
| --- | --- |
| `RESEND_API_KEY` | Secret. A Resend API key with sending access. Never prefix it with `PUBLIC_` and never commit it |
| `ENQUIRY_TO_EMAIL` | Where enquiries are delivered. Several addresses can be separated with commas |
| `ENQUIRY_FROM_EMAIL` | The sender, on a domain verified in Resend, for example `Hoddesdon Plant Hire website <enquiries@hoddesdonplant.co.uk>` |

If any of the three is missing, or Resend refuses the email, the visitor is
sent to `/enquiry-not-sent`, which asks them to call instead, and the reason is
written to the Netlify function log. Spam protection is a hidden honeypot field
(`leave-blank`) and length limits. There is no CAPTCHA. The function log also
records every outcome: "Enquiry sent through Resend, id …" for a sent email,
"Confirmation sent to the customer through Resend, id …" (or why it was not),
and "Enquiry dropped as spam" when the hidden field was filled. Email addresses
are removed from any error text before it is logged. The honeypot's name
must not look like anything a browser autofills (company, website, address and
so on): an earlier name, `company-website`, could be filled in by Chrome's
autofill, which silently dropped a real enquiry.

## The launch switch

`launched` in `src/config/site.ts` is `false`. While it is, every page carries
`noindex` and `robots.txt` blocks all crawlers, so the unfinished site cannot
appear in Google even if it is deployed. Set it to `true` on launch day.

## Deploying to Netlify

1. Push this folder to a Git repository and connect it in Netlify. `netlify.toml`
   sets the build command, publish folder and Node version.
   Astro needs Node 22.23.4 or newer, locally and on Netlify.
2. Once the Supabase tables exist, add `PUBLIC_SUPABASE_URL` and
   `PUBLIC_SUPABASE_PUBLISHABLE_KEY` in Netlify and redeploy. Use the
   publishable key only. Never add the secret or service role key.
3. Set up the enquiry emails (see below), then send a test of both forms from
   the deployed site.
4. Point the domain at the Netlify site and enable HTTPS.
5. On launch day set `launched: true`, deploy, then add the site to Google
   Search Console and submit `/sitemap.xml`.
