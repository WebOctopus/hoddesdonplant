# Handover notes

What the scaffold contains, what was checked, and what still needs a person.
Written 10 December 2026, updated 11 December 2026 (spreadsheet import and bulk publishing added).

## 1. What is built

- Brand tokens in one file (`src/styles/tokens.css`), and the client's logo
  and favicons (blue logo pack, 14 December). The header, footer, editor and
  emails use the digger logo without its date line, which the client chose on
  17 December; see `brand/README.md`.
- Pages: home, hire index, hire category, equipment page, areas index, seven
  town pages, about, contact, enquiry sent, blog (index, article, category),
  privacy, terms, 404.
- Hire catalogue data layer reading from Supabase, with example data as a
  fallback so the templates can be styled now.
- Enquiry form and a "request to book" form on every equipment page. Both post
  to `/api/enquiry`, which saves them for the Enquiries section (table applied
  as SG-20261214-01; needs `SUPABASE_SECRET_KEY` in Netlify), emails them
  through Resend with a link to the saved enquiry, then sends the customer a
  branded confirmation that repeats nothing they typed (see README,
  "Enquiries: saved, emailed and confirmed").
- About and contact (SG-20261228-01): the client's About us text (supplied 28
  December 2026), phone numbers, address, map and social media, changed in the
  editor at /admin/about. See README, "About and contact".
- Home page slider (SG-20261217-01): the editor's "Home page slider" section
  (under Photos) holds up to 8 images that fade one to the next behind the home
  page heading, which is fixed in `src/pages/index.astro`. With no images the
  home page shows the built-in photo. See README, "Home page slider".
- Main categories and subcategories (SG-20261216-01): a main category such as
  Plant Hire or Tool Hire holds subcategories such as Diggers or Gardening, and
  the equipment goes in the subcategories. Set with "Main category" on a
  category in the editor. The website shows a section for each main category on
  /hire, tabs for the subcategories on their pages, the main category in the
  breadcrumbs, and a menu of them all under "Hire equipment" in the header.
  Because every page carries that menu, the fixed pages (about, contact and so
  on) are now rendered on demand like the rest.
- Moving several pieces of equipment at once: tick them on the Equipment list,
  choose a category beside "Move selected to" and press Move. A check lists what
  moves before anything changes.
- Technical sheets: each piece of equipment can have one PDF (up to 20 MB),
  uploaded in the equipment editor and shown on its page under the
  specifications with View and Download buttons (applied as SG-20261215-01).
- Enquiries section at /admin/enquiries: every enquiry and booking request,
  newest first, with the number of new ones in the menu; filter by status,
  search, Booking requests and General enquiries in the menu; each one shows
  call and email buttons, the details, the page it came from and a link to the
  equipment, with a status (new, contacted, booked, closed) and the team's own
  notes. An enquiry whose email failed is flagged.
- Private editor, one sign-in for every part, with a menu down the left
  (Enquiries: All enquiries, Booking requests, General enquiries; Hire
  catalogue: Equipment, Categories, Import and export; Photos: Photo
  library, Match by file name; Blog: Articles, Write an article). Each item
  has its own address, so reload and Back work; on phones the menu is behind
  a Menu button. List rows show the name and its details on one line.
  - /admin: equipment. Categories (name, summary, introduction, picture,
    position, draft or published, Google settings) and equipment (category,
    make and model, summary, formatted description, specifications table,
    "suited to" list, up to 12 photos with descriptions and order, price text,
    home-page feature, position, draft or published, Google settings). Every
    box has the same limit as the database, and refusals are explained in
    plain words.
  - /admin/blog: the blog editor ported from First Place EMS, now with tables
    (paste one from a document, or use the Table button).
  - /admin/photos: the shared Photos library. Drop in photos or a whole
    folder; each keeps its file name. Rename and describe them, see which
    equipment uses each one, and delete unused ones. "Match by file name"
    lists every photo not on any equipment yet with a suggested item: an
    exact web address (`slug.jpg`, `slug-2.jpg` ...) always matches, and
    otherwise it goes by the tonnage and words in the name
    (`3T-Dumper-Front.jpg` to "3 Ton Front Tip Dumper"). When two items fit
    equally well it asks the editor to choose instead of guessing. Every
    suggestion can be changed before anything is attached, and the items
    that get photos are saved as drafts. In the equipment
    editor, "Choose from library" adds photos already uploaded, and "Add
    photos" files new ones in the library too.
  - "Import or export" in the equipment editor: export categories or
    equipment to a CSV file with every field, edit or add rows in a
    spreadsheet, and import it back. Rows are matched by web address. Before
    anything is saved, a check lists what each row changes, or the rows that
    need fixing. Every new or changed item is saved as a draft (a published
    one goes back to draft, with a warning), empty cells leave what is saved
    alone, nothing is ever deleted, and a file is saved all or nothing in one
    request. Photos are referred to by their file name in the Photos library.
    The equipment list can now be filtered to drafts or published items, and
    shows drafts after an import.
  - Publishing several at once: tick rows in the equipment or category list
    (or "Select all drafts"), then "Publish selected" or "Back to draft". A
    check in the page says what will happen first: items without a summary
    are left out and named, equipment in a draft category is flagged, and a
    category going back to draft says how much published equipment it hides.
    One request then changes the status of them all and nothing else.
- SEO layer: titles and descriptions, canonical URLs, LocalBusiness,
  breadcrumb, Service and BlogPosting structured data, `sitemap.xml`,
  `rss.xml`, `robots.txt`, and a launch switch that keeps everything out of
  Google until it is turned on.
- Empty mount point for the AI chat assistant.

## 2. What was checked

- `astro check` reports 0 errors, and `npm run build` completes.
- Every route was requested from the dev server: real pages return 200, unknown
  categories, equipment, areas and articles return 404 with a helpful page.
- Home, category, equipment, town and contact pages were viewed at desktop and
  phone widths with no browser console errors.
- The enquiry handler was tested with the Resend call replaced by a stand-in:
  valid enquiries and booking requests produce the right email, a filled
  honeypot is dropped, missing or malformed fields are rejected, line breaks
  cannot be injected into the subject, and HTML typed into a field is escaped.
- The endpoint was posted to on the dev server: bad and unconfigured
  submissions redirect to the "not sent" page, and a post from another website
  is refused.
- Both editors were driven in a browser against a stand-in for Supabase (the
  real project was never contacted): 30 checks passed, covering sign-in for an
  editor and a non-editor, adding and publishing categories and equipment,
  photo upload and ordering, the half-empty specification and duplicate web
  address messages, equipment in a draft category being flagged as hidden,
  refusing to delete a category that still has equipment, the unsaved-changes
  warning, and saving a blog draft. Desktop and phone widths were checked.
  After the left-hand menu was added (14 December) every suite was rerun and
  extended: 38 checks in the main run, plus 18 for the menu itself (each item
  opens the right view at its own address, Back, Forward and reload, the
  unsaved-changes question on a menu link, folding groups, the phone Menu
  button, the menu hidden when signed out, and rows on one line).
- The spreadsheet import was checked the same way (45 browser checks, plus 67
  checks of the import rules on their own): an export re-imported changes
  nothing; a file with a problem row saves nothing and names every problem;
  a good file sends one request with complete draft rows; untouched fields are
  sent exactly as saved; a file changed by someone else since it was checked,
  or refused by the database, saves nothing; wrong files, Excel workbooks and
  older Excel "CSV" files with a £ sign are handled; and a category going
  back to draft warns about the equipment it hides.
- Match by file name was checked with the client's real photo names and
  equipment (17 browser checks, plus 22 checks of the matching rules): each
  dumper photo is suggested to the right size, `3T-Dumper-Side.jpg` asks for a
  choice between the two 3 tonne dumpers, photos already on equipment are left
  alone, and only the choices made are saved.
- Publishing several at once was checked the same way (28 browser checks):
  ticking and "Select all drafts", the check before going ahead, items without
  a summary left out, a single request that changes only the status, ticks
  hidden by a filter dropped, and categories published and put back to draft.

- First Netlify deploy (11 December): every page rendered on demand failed
  with a 500, because Netlify's function runtime refused to load
  `sanitize-html`'s ES-module-only dependencies (ERR_REQUIRE_ESM). The build
  now bundles `sanitize-html` and its whole dependency tree, read from
  `node_modules` (see `bundleSanitizer` in `astro.config.mjs`). Bundling only
  part of the tree left packages that Netlify did not ship ("Cannot find
  module"), so the check is an isolated copy of the built function, with no
  access to the project's `node_modules` and with require() of ES modules
  switched off: the home page, catalogue, a category, blog, a town page and
  the sitemap all returned 200, and descriptions were still cleaned.
  `npm run dev` is unaffected.

Not checked, because it needs a deployed site or a database:

- Real email delivery was tested on 14 December: hoddesdonplant.co.uk is
  verified in Resend (EU region, records in IONOS), and both forms delivered
  to a test inbox from the live netlify.app site. The customer confirmation was
  added afterwards and tested with a stand-in for Resend; send one more test of
  each form after it deploys. Delivery into the sales@ IONOS mailbox is not yet
  tested.
- The editors' tests ran against a stand-in for Supabase. Jamie has used them
  against the real project, and on 11 December the deployed site at
  https://hoddesdonplanthire.netlify.app showed the real dumpers, photos and
  prices from Supabase.

## 3. Not built yet

- **AI chat assistant.** Left until last, as planned.
- **Photos.** Equipment without a photo shows "Photo to follow". The dumpers
  have theirs; the rest of the range still needs photos.
- **Open Graph share image.** None set, so shared links show no picture.
- **Netlify site.** Live at https://hoddesdonplanthire.netlify.app, built
  from `main` on GitHub (WebOctopus/hoddesdonplant), with the two Supabase
  variables and the three Resend variables set. Still to do: the custom
  domain and the launch switch.
- **Resend.** Done: hoddesdonplant.co.uk verified on 14 December. Before
  launch, `ENQUIRY_TO_EMAIL` goes back to sales@ and `ENQUIRY_FROM_EMAIL`
  should be a separate sender such as `Hoddesdon Plant Hire website
  <enquiries@hoddesdonplant.co.uk>`, so enquiries are not "from sales@ to
  sales@".

## 4. Supabase

Project `keldfmxlrujiufucpmnn`, on the guardian register as a build project
with the "public site" access model.

Applied:

| Change | Migration | What it did |
| --- | --- | --- |
| SG-20261211-01 | `20261211101400_secure_baseline` | Secure baseline. Nothing new is reachable through the API until a migration grants it, RLS switches on for every new table, new views run as the caller, and the `private` and `backup` schemas exist. Also stops anyone calling Supabase's original `public.rls_auto_enable()`. Security advisor clean afterwards. |
| SG-20261211-02 | `20261211102445_blog_public_site` | Blog: `blog_categories`, `blog_posts`, the `blog-images` bucket and the shared `private.set_updated_at()` trigger. The First Place EMS blog SQL without its `private` schema lines. Tested after applying as a visitor, a signed-in non-editor and an editor. |
| SG-20261211-03 | `20261211104404_hire_catalogue` | Hire catalogue: `hire_categories`, `hire_products` and the `hire-images` bucket. Visitors see a product only while both it and its category are published, so putting a category back to draft hides everything in it. Tested after applying as a visitor, a signed-in non-editor and an editor. |
| SG-20261211-05 | `20261211133838_photo_library` | Photos library: `hire_media` lists every equipment photo by its original file name (unique, ignoring capitals) so editors share one library and spreadsheet imports can refer to photos by name. Any editor may now delete any equipment photo, not only their own. Tested after applying as a visitor, a signed-in non-editor and an editor. |
| SG-20261214-01 | `20261214140123_enquiries` | Enquiries: `public.enquiries` for the Enquiries section. Only the server (service_role, through the form handler with `SUPABASE_SECRET_KEY`) adds rows; editors read, set the status and notes, and delete; visitors and other signed-in users get nothing. Rows older than 12 months are deleted when a new one arrives. Dry run passed on 14 December with TEST rows as a visitor, test-a, an editor and the server, then applied the same day; checked afterwards as a visitor, test-a and an editor. Security advisor: nothing new. |
| SG-20261215-01 | `20261215120004_technical_sheets` | Technical sheets: `hire_products.datasheet_path`, `datasheet_name`, `datasheet_size` (all set or all empty; visitors may read them) and the public `hire-documents` bucket (PDFs only, 20 MB) where editors upload to their own folder and may see and remove any sheet. Dry run passed on 15 December with TEST rows as an editor, test-a and a visitor; applied the same day; checked afterwards, including a visitor reading every column the equipment pages ask for. Security advisor: nothing new. The website code that reads the columns was deployed after it. |
| SG-20261216-01 | `20261216142407_subcategories` | Subcategories: `hire_categories.parent_id` (the main category a subcategory is in), a trigger that keeps it to two levels (errors `HC001` and `HC002`), and `private.hire_category_is_published()` so visitors see a subcategory, and the equipment in it, only while its main category is published too. Visitors were given USAGE on the `private` schema and EXECUTE on that one function, nothing else there. A main category cannot be deleted while a subcategory of it stays. Dry run passed on 16 December with TEST rows as an editor, test-a and a visitor; applied the same day; checked afterwards as a visitor, test-a and an editor, with both existing categories and all 11 pieces of equipment unchanged. Security advisor: nothing new. The website code that reads the column was deployed after it. |
| SG-20261217-01 | `20261217131259_hero_slides` | Home page slider: `public.hero_slides` lists the images that play behind the home page heading (two files each in the existing `hire-images` bucket, the order, which side stays in view, and shown or hidden). Visitors read published images, public columns only; editors add files from their own folder, change focus, order and status, and remove any; other signed-in users get the same as a visitor. No storage change. Dry run passed on 17 December with TEST rows as a visitor, test-a and an editor (a file in another folder, a file name with a space, an unknown focus, setting the uploader and swapping the file were all refused), then applied the same day; structure and grants checked afterwards. Security advisor: nothing new. |
| SG-20261228-01 | `20261228113322_site_details` | About and contact: `public.site_details`, a single row with the About us text, phone numbers, address, map search and social media. Anyone reads it, editors change it, nobody adds or deletes rows through the API. Dry run passed on 28 December as a visitor, test-a and an editor, then applied the same day; grants and rules checked afterwards. Security advisor: nothing new. |

Their dry runs and rollbacks are in `supabase/dryruns/` and `supabase/rollbacks/`.
The rollbacks have not been tested.

Nothing is waiting in `supabase/drafts/`.

Saving enquiries also needs `SUPABASE_SECRET_KEY` in Netlify (a Supabase secret
key, created by Jamie; see README). Until it is set, enquiries are emailed but
not saved, and the Enquiries page says saving is not switched on.

Test logins: `test-a@example.invalid` (a0df46d0-a4cb-404a-9207-4e25a734d767,
not an editor) and `test-b@example.invalid` (0e8ee288-d1f9-4a3b-9ade-0dfe35a27310,
made an editor by SG-20261211-04, recorded in `supabase/test-data/`). The
isolation sweep passed as both on 11 December: each sees only published rows,
the same as a visitor. Remove both logins, or give them strong passwords,
before launch.

Still needed from Jamie:

1. Create the client's login and give it editor access, as on First Place EMS.
2. Before launch: turn on leaked-password protection in the Auth settings (the
   security advisor flags it; it needs the Pro plan).

## 5. Waiting on the client

Set in `src/config/site.ts` unless noted. Empty values are hidden on the site.

- The equipment list, with makes and models.
- Founding year. The other agency's quote said 1972 and Companies House shows
  the company formed in 1976. `establishedYear` is empty until confirmed.
- Opening hours.
- Email address. The old domain's mailboxes are not accessible, so `email` is empty.
- Whether they deliver. `offersDelivery` is false, so the site talks about
  collection only and the booking form does not offer delivery.
- Domain. `hoddesdonplant.co.uk` is registered with IONOS and paid to May 2028,
  and the owner is trying to recover the login. The site URL assumes it comes
  back. Change it in `site.ts` and `astro.config.mjs` if not.
- Their conditions of hire, for the terms page.

## 6. Draft copy to rewrite

All wording on the site is a first draft written without the client. Treat it
as placeholder that reads properly, not as approved copy.

- **Town pages** (`src/data/areas.ts`). Each needs real local detail so the
  seven pages are not the same text with the name changed. The "also covering"
  place names and the references to the A10 should be checked by someone who
  knows the area. `journeyNote` is empty on all of them.
- **About page.** The client's own text, word for word. Ask her about "five-generations"
  (the text names two: Gerry Butler and his daughter Annette).
- **Home page.** "How hiring works" assumes collection from the depot.
- **Privacy and terms.** Sensible first drafts, not legal advice. The 12-month
  enquiry retention period is an assumption. The privacy notice names Resend
  and Netlify as the companies that handle enquiries.
- **Example equipment** (`src/data/seed.ts`). Invented placeholders. None of it
  is the client's real range, and every specification reads "To be confirmed".
