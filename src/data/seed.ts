// EXAMPLE DATA, used only while the site is not connected to Supabase.
//
// It exists so the catalogue pages can be built and styled before the real
// equipment list arrives. Every item is marked `placeholder: true`, which shows
// an "Example listing" label on the site. None of it is the client's real range.
//
// As soon as PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_PUBLISHABLE_KEY are set,
// this file is ignored and the catalogue comes from the database.

import type { HireCategory, HireProduct } from '../lib/catalogue';

export const seedCategories: HireCategory[] = [
  {
    id: 'seed-cat-1',
    slug: 'mini-diggers',
    name: 'Mini Diggers',
    summary: 'Micro and mini diggers for footings, drainage, driveways and garden work.',
    intro:
      'Micro and mini diggers for hire by the day, weekend or week. Choose by the width of your access and the depth you need to dig.',
    image_url: null,
    image_alt: null,
    sort_order: 10,
    seo_title: null,
    seo_description: null,
  },
  {
    id: 'seed-cat-2',
    slug: 'dumpers',
    name: 'Dumpers',
    summary: 'Tracked and wheeled dumpers for moving spoil, hardcore and materials.',
    intro:
      'Dumpers for shifting spoil and materials around site, from narrow tracked machines that fit through a garden gate to larger site dumpers.',
    image_url: null,
    image_alt: null,
    sort_order: 20,
    seo_title: null,
    seo_description: null,
  },
  {
    id: 'seed-cat-3',
    slug: 'landscaping-equipment',
    name: 'Landscaping Equipment',
    summary: 'Turf cutters, rotavators and garden machinery for landscaping jobs.',
    intro: 'Machinery for lawns, beds and borders. Hire what you need for the weekend and hand it back when the job is done.',
    image_url: null,
    image_alt: null,
    sort_order: 30,
    seo_title: null,
    seo_description: null,
  },
  {
    id: 'seed-cat-4',
    slug: 'tool-hire',
    name: 'Tool Hire',
    summary: 'Small and medium tools for building, groundwork and DIY.',
    intro: 'Compaction, concreting, breaking and general building tools for trade and DIY jobs.',
    image_url: null,
    image_alt: null,
    sort_order: 40,
    seo_title: null,
    seo_description: null,
  },
];

function example(
  n: number,
  category: HireCategory,
  slug: string,
  title: string,
  summary: string,
  suited: string[],
  specs: { label: string; value: string }[],
  featured = false,
): HireProduct {
  return {
    id: `seed-prod-${n}`,
    slug,
    category_id: category.id,
    title,
    make: null,
    model: null,
    summary,
    description_html: `<p>${summary}</p><p>This is example text. The real description will cover what the machine is good at, what it will not do and anything a first-time hirer should know.</p>`,
    specs,
    suited_for: suited,
    images: [],
    price_from: null,
    featured,
    sort_order: n * 10,
    updated_at: null,
    seo_title: null,
    seo_description: null,
    placeholder: true,
    category,
  };
}

const [diggers, dumpers, landscaping, tools] = seedCategories;
const tbc = 'To be confirmed';

export const seedProducts: HireProduct[] = [
  example(
    1,
    diggers,
    'micro-digger',
    'Micro Digger',
    'A compact digger that fits through a standard garden gate.',
    ['Garden makeovers', 'Small footings', 'Ponds and drainage'],
    [
      { label: 'Operating weight', value: tbc },
      { label: 'Width', value: tbc },
      { label: 'Maximum dig depth', value: tbc },
    ],
    true,
  ),
  example(
    2,
    diggers,
    'mini-digger-1-5-tonne',
    '1.5 Tonne Mini Digger',
    'The all-rounder for footings, trenches and driveways.',
    ['Extension footings', 'Driveways', 'Service trenches'],
    [
      { label: 'Operating weight', value: tbc },
      { label: 'Width', value: tbc },
      { label: 'Maximum dig depth', value: tbc },
    ],
    true,
  ),
  example(
    3,
    dumpers,
    'tracked-dumper',
    'Tracked Dumper',
    'A narrow tracked dumper for moving spoil where access is tight.',
    ['Back gardens', 'Soft ground', 'Working alongside a micro digger'],
    [
      { label: 'Maximum load', value: tbc },
      { label: 'Width', value: tbc },
    ],
    true,
  ),
  example(
    4,
    dumpers,
    'site-dumper',
    'Site Dumper',
    'A wheeled dumper for shifting larger loads around site.',
    ['Groundworks', 'Site clearance'],
    [
      { label: 'Maximum load', value: tbc },
      { label: 'Width', value: tbc },
    ],
  ),
  example(
    5,
    landscaping,
    'turf-cutter',
    'Turf Cutter',
    'Lifts old turf in clean strips ready for a new lawn or patio.',
    ['Lawn replacement', 'Preparing for paving'],
    [{ label: 'Cutting width', value: tbc }],
    true,
  ),
  example(
    6,
    landscaping,
    'rotavator',
    'Rotavator',
    'Breaks up and turns over soil for beds, borders and lawns.',
    ['New lawns', 'Vegetable beds'],
    [{ label: 'Working width', value: tbc }],
  ),
  example(
    7,
    tools,
    'plate-compactor',
    'Plate Compactor',
    'Compacts sub-base and sand for patios, paths and driveways.',
    ['Patios and paths', 'Block paving'],
    [{ label: 'Plate width', value: tbc }],
  ),
  example(
    8,
    tools,
    'cement-mixer',
    'Cement Mixer',
    'A mixer for concrete and mortar on small building jobs.',
    ['Footings', 'Bricklaying', 'Post holes'],
    [{ label: 'Drum capacity', value: tbc }],
  ),
];
