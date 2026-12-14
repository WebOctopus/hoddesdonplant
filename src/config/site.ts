// One place for everything that is likely to change: contact details, hours,
// the launch switch and the navigation. Pages read from here, so edit once.
//
// Anything marked TODO is a placeholder that the client has not confirmed yet.
// Empty strings and empty lists are hidden on the site, so nothing unconfirmed
// is shown as fact.

export interface Hours {
  days: string;
  time: string;
  schema: { day: string | string[]; opens: string; closes: string } | null;
}

export const site = {
  name: 'Hoddesdon Plant Hire',
  shortName: 'Hoddesdon Plant Hire',

  // Provisional. The business's old domain is being recovered from IONOS.
  // Change here and in astro.config.mjs if a different domain is used.
  url: 'https://hoddesdonplant.co.uk',

  description:
    'Mini digger, dumper, landscaping equipment and tool hire in Hoddesdon, Hertfordshire. Family-run hire depot on Pindar Road serving trade and DIY customers across Hertfordshire, Essex and north London.',

  // LAUNCH SWITCH. While false, every page carries "noindex" and robots.txt
  // blocks all crawlers, so the unfinished site cannot appear in Google.
  // Set to true on launch day.
  launched: false,

  // TODO: confirm the year with the client (the other agency's quote said 1972,
  // Companies House shows the company formed in 1976). Leave null until confirmed.
  establishedYear: 1976 as number | null, // from the logo and brand guidelines (EST. 1976)

  contact: {
    phoneDisplay: '01992 443161',
    phoneHref: '+441992443161',
    // TODO: add once the new mailbox exists. Hidden on the site while empty.
    email: '',
  },

  address: {
    venue: 'Hoddesdon Plant Hire',
    street: 'Unit 21, Pindar Road',
    town: 'Hoddesdon',
    county: 'Hertfordshire',
    postcode: 'EN11 0DE',
  },

  // TODO: confirm opening hours. Hidden on the site while empty.
  // Example: { days: 'Monday to Friday', time: '7:30am to 5:00pm',
  //            schema: { day: ['Monday','Tuesday','Wednesday','Thursday','Friday'], opens: '07:30', closes: '17:00' } }
  hours: [] as Hours[],

  // Shown as the default author on blog articles.
  blogAuthor: 'Hoddesdon Plant Hire',

  // How far the business wants enquiries from, in miles. Used in copy only.
  serviceRadiusMiles: 20,

  // TODO: confirm with the client whether they deliver, and to where. While
  // false, the site talks about collection from the depot only and the booking
  // form does not offer delivery.
  offersDelivery: false,

  social: {
    facebook: 'https://www.facebook.com/HoddesdonPlantHire/',
  },

  // The AI chat assistant is added last. While false, nothing is loaded.
  chatbot: { enabled: false },
};

export const mainNav = [
  { href: '/hire', label: 'Hire equipment' },
  { href: '/areas', label: 'Areas we cover' },
  { href: '/about', label: 'About' },
  { href: '/blog', label: 'Blog' },
  { href: '/contact', label: 'Contact' },
];

export const mapsUrl =
  'https://www.google.com/maps/search/?api=1&query=' +
  encodeURIComponent('Hoddesdon Plant Hire, Unit 21 Pindar Road, Hoddesdon EN11 0DE');

export const mapsEmbedUrl =
  'https://www.google.com/maps?q=' + encodeURIComponent('Unit 21 Pindar Road, Hoddesdon EN11 0DE') + '&output=embed';

export function fullAddress(): string {
  const a = site.address;
  return `${a.street}, ${a.town}, ${a.county}, ${a.postcode}`;
}
