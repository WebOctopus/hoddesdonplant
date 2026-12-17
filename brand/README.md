# Brand files

`originals/` holds the client's blue logo pack as supplied on 14 December 2026: four
logo PNGs and the brand guidelines PDF. They are not published; the website uses
smaller copies made from them. The guidelines give the brand blue as #084397, and
every logo and icon on the site is recoloured to exactly that (the PNG exports are
a little darker).

| Website file | Made from | What it is |
| --- | --- | --- |
| `public/brand/logo-digger-blue.png` | 01 | Header logo: the digger beside the wording, without the "EST. 1976" line. Transparent, brand blue #084397, 748 × 188 (3× its size on screen) |
| `public/brand/logo-digger-white.png` | 01 | The same in white, for the dark footer, the editor and the emails |
| `public/brand/logo-blue.png`, `logo-white.png` | 03 | The text-only logo, used until 17 December 2026. No page uses it now. Keep `logo-white.png`: emails sent before the change still load it |
| `public/brand/logo-square.png` | 02 | 600 × 600 stacked logo, given to Google in the business details |
| `public/favicon.ico` | 04 | Browser tab icon, 16, 32 and 48 px: the excavator only, lines thickened so it reads at 16 px |
| `public/apple-touch-icon.png`, `public/icon-192.png`, `public/icon-512.png` | 04 | Home screen icons: the excavator on white |

"EST. 1976" is left off the icons because it would be a few pixels high there, as
the guidelines allow ("use without the date at very small sizes").
The white parts of the logos are transparent, so the letters in the "PLANT HIRE"
bar show whatever is behind them.

## Which logo, and why

The site first used the text-only logo (03). On 17 December 2026 the client saw
both in the header side by side and chose the digger logo (01). At header size
its "EST. 1976" line would be about 5 pixels tall, so the website copies leave
that line off, as the guidelines allow; the home page says "Family run since
1976" directly under the header. The sizes are set in
`src/components/Logo.astro`: the logo shrinks on phones narrower than about
380 px, and is a little smaller on screens between 961 and 1056 px wide so the
menu stays on one line.

## Home page photo

`public/hero/` holds the home page hero photo (supplied by Web Octopus on
14 December 2026 as `Excavator_Shaping_the_Earth.png`, 1983 × 793) in four WebP
sizes (768 to 1983 px wide) and one JPEG for older browsers.

Since 17 December 2026 this is the fallback: the editor's "Home page slider"
section chooses the images, and this photo shows only while no image is in the
slider (or the slider cannot be read).
