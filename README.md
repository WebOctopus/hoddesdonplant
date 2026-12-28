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
| Logo | `src/components/Logo.astro` (the client's digger logo, from `public/brand/`; its sizes are set there), favicons in `public/`; originals and notes in `brand/` |
| Font files | the two `@fontsource-variable` imports at the top of `src/layouts/Base.astro` |

`src/styles/global.css` holds layout and components and reads every colour from
the tokens, so it should not need touching for a rebrand.

## How it is put together

| Part | Where | Notes |
| --- | --- | --- |
| Contact details, hours, launch switch, navigation | `src/config/site.ts` | The live phone number, address and social links are changed in the editor (see "About and contact"); the ones here are the fallback. Edit once, used everywhere. Empty values are hidden on the site |
| Town pages | `src/data/areas.ts` | One entry per page at `/areas/<slug>`. Added to the footer and sitemap automatically |
| Hire catalogue | `src/lib/catalogue.ts`, `src/pages/hire/` | Categories and equipment from Supabase, rendered on demand |
| Main categories and subcategories | `hire_categories.parent_id` (SG-20261216-01), `categoryTree()` in `src/lib/catalogue.ts`, `src/components/CategoryTabs.astro` | Two levels: a main category (Plant Hire, Tool Hire) holds subcategories (Diggers, Gardening), and equipment goes in the subcategories. Every category has its own page at `/hire/<web address>`, and equipment stays at `/hire/<its category>/<its web address>`. A main category's page shows a section for each subcategory (four machines each, with a link to the rest); the subcategories are also tabs under the page header. A subcategory is only on the website while it and its main category are both published: the database enforces that, and the equipment follows. In the editor: the "Main category" choice on a category, and the "Main category" column of the categories spreadsheet |
| Categories with no equipment | `src/pages/hire/[category]/index.astro`, `src/components/BookingForm.astro` | A category with no published equipment is hired as if it were the equipment: its picture with the booking form beside it. Requests arrive as bookings named after the category. It changes to the usual equipment list as soon as something is published in it. On a main category page, empty subcategories show as cards. |
| Hire menu | `src/components/Header.astro` | The panel under "Hire equipment" in the header: a column for each main category with its subcategories under it, and the call box as the last column, all on one row (up to five category columns; more wrap underneath). While no category has subcategories, they are listed in a single column. Opens when the mouse points at it, or with the arrow button (keyboard and phones). Without JavaScript the link still goes to `/hire` |
| Technical sheets | `src/components/TechSheet.astro`, the "Technical sheet" section of the equipment editor | One PDF per piece of equipment, in the public `hire-documents` bucket (PDFs only, up to 20 MB). Shown under the specifications with View and Download buttons. A replaced or removed PDF is deleted from storage when the equipment is saved, and when the equipment is deleted |
| Menu icons | `src/lib/hire-icons.ts`, `src/components/HireIcon.astro` | A small line drawing beside each entry in the hire menu (digger, wacker plate, acrow prop ...), drawn for this site, 42 in all. The drawing is chosen from the category's name by the word rules at the bottom of `hire-icons.ts`, so a renamed or new category picks one up by itself; a name nothing matches gets a spanner. To add one: draw it on a 24 by 24 grid in `ICONS`, then add a rule |
| Moving equipment between categories | `src/scripts/admin-equipment.ts` | On the Equipment list: tick the machines, choose a category beside "Move selected to" and press Move. A check names what moves and where, says if anything will appear on or leave the website, and that the web addresses change (the category is part of the address); one request then moves them all. The choices are the same as in the equipment editor: subcategories, and categories without any |
| Deleting equipment and categories | `src/scripts/admin-equipment.ts` | Delete on each row of the Equipment and Categories lists (press, then Confirm within 5 seconds), "Delete selected" for ticked rows (a check lists what goes first), or Delete inside the editor. A category with equipment in it cannot be deleted: the database refuses (`ON DELETE RESTRICT`). Nor can a main category while a subcategory of it is staying; ticking the subcategories too deletes them together. Enquiries about deleted equipment keep the machine's name; photos stay in the photo library |
| Example equipment | `src/data/seed.ts` | Only used while Supabase is not connected |
| Enquiry form | `src/components/EnquiryForm.astro` | Posts to `/api/enquiry` |
| Booking request form | `src/components/BookingForm.astro` | Posts to `/api/enquiry`. A request, not a live booking |
| Form handler | `src/pages/api/enquiry.ts`, `src/lib/enquiries.ts`, `src/lib/enquiry-store.ts` | Checks the submission, saves it for the Enquiries section, emails it through Resend and confirms to the customer |
| Enquiries section | `src/pages/admin/enquiries.astro`, `src/scripts/admin-enquiries.ts` | Private, at /admin/enquiries. Every enquiry and booking request, with a status and notes |
| Blog pages | `src/pages/blog/` | Rendered on demand from Supabase |
| Equipment editor | `src/pages/admin/index.astro`, `src/scripts/admin-equipment.ts`, `src/scripts/admin-catalogue.ts` | Private, at /admin. Categories and equipment |
| Spreadsheet import and export | `src/scripts/admin-sheets.ts` | "Import and export" in the editor's menu (/admin#import-export). CSV files; every imported change is saved as a draft |
| Photos library | `src/pages/admin/photos.astro`, `src/scripts/admin-photos.ts`, `src/scripts/admin-media.ts`, `src/scripts/admin-match.ts` | Private, at /admin/photos. Shared equipment photos, matched to equipment by file name (web address, or tonnage and words) |
| Home page slider | `src/pages/admin/slider.astro`, `src/scripts/admin-slider.ts`, `src/lib/hero.ts`, the hero in `src/pages/index.astro` | Private, at /admin/slider. The images that play behind the heading at the top of the home page: add up to 8, put them in order, hide or delete them, and choose which side of each stays in view when the screen crops it. Each upload is stored twice in the `hire-images` bucket, 2,000 px wide for computers and 1,280 px for phones; the list is `public.hero_slides` (SG-20261217-01). The heading, text and buttons are fixed in `index.astro`. With no images, or if the list cannot be read, the home page shows the built-in photo in `public/hero/`. One image shows without sliding. Several fade every 6 seconds (`SLIDE_SECONDS`), with a Pause button and a dot for each; visitors who ask their device for less motion get it paused. Only the first image loads with the page; each of the others loads just before its turn. |
| About and contact | `src/pages/admin/about.astro`, `src/scripts/admin-about.ts`, `src/lib/site-details.ts`, `src/lib/business.ts`, `src/data/about.ts` | Private, at /admin/about. The About us text, main and second phone, address, Google map and social media. One row in `public.site_details` (SG-20261228-01). Pages and emails read it with `getSite()`; if it cannot be read they use the last good copy, then `src/config/site.ts` and `src/data/about.ts`. Town copy that names Pindar Road or Hoddesdon in a sentence is fixed in the code and does not follow the address. |
| Blog editor | `src/pages/admin/blog.astro`, `src/scripts/admin-blog.ts` | Private, at /admin/blog |
| Editor menu, sign-in and uploads | `src/components/AdminShell.astro`, `src/scripts/admin-core.ts`, `src/styles/admin.css` | Shared by all the editors. Not indexed. See "The editor's menu" below |
| Structured data | `src/lib/schema.ts` | LocalBusiness, breadcrumbs, Service, BlogPosting |
| Chat assistant | `src/components/ChatWidget.astro` | Empty mount point, switched on in `site.ts` |
| Database | `supabase/migrations/` | Applied migrations. Dry runs and rollbacks sit beside them in `supabase/dryruns/` and `supabase/rollbacks/` |

Every public page is rendered on demand by a Netlify function and cached at the
edge for a minute, so an edit in the admin is live without a rebuild. That
includes the fixed pages (about, contact, areas list, legal, the not-found
page): their content does not change, but the hire menu in the header lists the
categories, which do. Only the editor pages under `/admin` are prerendered.

## The editor's menu

Every editor page has the same menu down the left, in three groups:

| Group | Item | Address |
| --- | --- | --- |
| Enquiries | All enquiries (with the number of new ones) | `/admin/enquiries` |
| | Booking requests | `/admin/enquiries#bookings` |
| | General enquiries | `/admin/enquiries#general` |
| | (one enquiry, linked from its email) | `/admin/enquiries#id=<id>` |
| Hire catalogue | Equipment | `/admin` |
| | Categories | `/admin#categories` |
| | Import and export | `/admin#import-export` |
| | (one piece of equipment, linked from an enquiry) | `/admin#product=<id>` |
| Photos | Photo library | `/admin/photos` |
| | Match by file name | `/admin/photos#match` |
| | Home page slider | `/admin/slider` |
| Website | About and contact | `/admin/about` |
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

## Enquiries: saved, emailed and confirmed

Both forms post to `/api/enquiry`, a Netlify function that checks the
submission, then:

1. **Saves it** in `public.enquiries` (SG-20261214-01), so it appears in the
   Enquiries section of the editor. This uses `SUPABASE_SECRET_KEY`, a Supabase
   secret key that only this server code has; nothing in the browser can add an
   enquiry. Saving is best effort: without the key, or before the table exists,
   the rest still happens and the editor page says saving is not switched on.
2. **Emails it to the business** through Resend. The visitor's address is set
   as the reply-to, so the client just hits reply. When it was saved, the email
   also links straight to it in the editor.
3. **Records whether that email went out**, so the editor flags any enquiry
   whose email failed (then the editor holds the only copy).

The visitor is thanked if it was saved or emailed; only if both fail are they
sent to `/enquiry-not-sent`, which asks them to call. Saved enquiries older than
12 months are deleted automatically each time a new one arrives, as the
privacy notice says. Editors can change only the status (new, contacted,
booked, closed) and their own notes, never what the customer sent.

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

Four environment variables, in Netlify and in `.env` for local testing:

| Variable | What it is |
| --- | --- |
| `RESEND_API_KEY` | Secret. A Resend API key with sending access. Never prefix it with `PUBLIC_` and never commit it |
| `ENQUIRY_TO_EMAIL` | Where enquiries are delivered. Several addresses can be separated with commas |
| `ENQUIRY_FROM_EMAIL` | The sender, on a domain verified in Resend, for example `Hoddesdon Plant Hire website <enquiries@hoddesdonplant.co.uk>` |
| `SUPABASE_SECRET_KEY` | Secret. A Supabase secret key (Project Settings, API Keys, "Create new secret key", named for example `netlify-enquiries`). Used only to save enquiries. It can read and write every table, so keep it only in Netlify, mark it secret, never prefix it with `PUBLIC_`, and revoke it in Supabase if it is ever exposed |

If the Resend settings are missing, or Resend refuses the email, and the
enquiry could not be saved either, the visitor is sent to `/enquiry-not-sent`,
which asks them to call instead, and the reason is written to the Netlify
function log. Spam protection is a hidden honeypot field
(`leave-blank`) and length limits. There is no CAPTCHA. The function log also
records every outcome: "Enquiry saved for the editor, id …" (or why not),
"Enquiry sent through Resend, id …" for a sent email,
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
