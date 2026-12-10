// One entry per town page at /areas/<slug>. Add an entry and the page, the
// areas index, the footer and the sitemap all pick it up.
//
// DRAFT COPY. Every intro below is a first draft written without input from the
// client. Before launch each page needs local detail that only they know (jobs
// they do there, how long it takes to reach, where customers come from), so
// that no two town pages read the same. Google ignores town pages that are the
// same text with the name swapped.

export interface Area {
  slug: string;
  name: string;
  county: string;
  /** One sentence for cards, link lists and the meta description. */
  summary: string;
  /** Paragraphs for the top of the page. */
  intro: string[];
  /** Nearby places also covered from this page. */
  nearby: string[];
  /**
   * TODO: journey from the depot, in the client's words, for example
   * "About 15 minutes from our Pindar Road depot via the A10". Hidden while empty.
   */
  journeyNote: string;
}

export const areas: Area[] = [
  {
    slug: 'hoddesdon',
    name: 'Hoddesdon',
    county: 'Hertfordshire',
    summary: 'Plant and tool hire from our own depot on Pindar Road, Hoddesdon.',
    intro: [
      'Hoddesdon is home. Our depot is on Pindar Road, so if you are working in the town you can call in and see the equipment for yourself.',
      'We hire mini diggers, dumpers, landscaping equipment and tools to builders, groundworkers, landscapers and homeowners across the town.',
    ],
    nearby: ['Rye Park', 'Stanstead Abbotts', 'Roydon', 'Nazeing'],
    journeyNote: '',
  },
  {
    slug: 'broxbourne',
    name: 'Broxbourne',
    county: 'Hertfordshire',
    summary: 'Mini digger, dumper and tool hire for Broxbourne, from the depot next door in Hoddesdon.',
    intro: [
      'Broxbourne is on our doorstep, just south of the depot in Hoddesdon.',
      'Whether it is a driveway, a garden makeover or footings for an extension, we can supply the digger, the dumper and the tools to go with them.',
    ],
    nearby: ['Wormley', 'Turnford', 'Nazeing'],
    journeyNote: '',
  },
  {
    slug: 'cheshunt',
    name: 'Cheshunt',
    county: 'Hertfordshire',
    summary: 'Plant and tool hire for Cheshunt and Waltham Cross from our Hoddesdon depot.',
    intro: [
      'We hire plant and tools to trade and DIY customers in Cheshunt, a short run down the A10 from our depot in Hoddesdon.',
      'Tell us about the job and the access you have, and we will help you choose the right size of machine.',
    ],
    nearby: ['Waltham Cross', 'Goffs Oak', 'Turnford', 'Waltham Abbey'],
    journeyNote: '',
  },
  {
    slug: 'harlow',
    name: 'Harlow',
    county: 'Essex',
    summary: 'Mini digger, dumper and tool hire for Harlow and the surrounding villages.',
    intro: [
      'Harlow is just over the county border from our depot in Hoddesdon, and we hire to builders, landscapers and homeowners across the town.',
      'From a micro digger for a tight back garden to a dumper for moving spoil, ask us what is available for your dates.',
    ],
    nearby: ['Roydon', 'Nazeing', 'Sawbridgeworth', 'Epping'],
    journeyNote: '',
  },
  {
    slug: 'ware',
    name: 'Ware',
    county: 'Hertfordshire',
    summary: 'Plant, landscaping equipment and tool hire for Ware, from our depot in Hoddesdon.',
    intro: [
      'Ware is a few miles north of our Hoddesdon depot, and we hire plant and tools to trade and DIY customers in the town.',
      'If you are not sure what you need, describe the job and we will suggest the equipment to match.',
    ],
    nearby: ['Great Amwell', 'Stanstead Abbotts', 'Wareside', 'Hertford'],
    journeyNote: '',
  },
  {
    slug: 'hertford',
    name: 'Hertford',
    county: 'Hertfordshire',
    summary: 'Mini digger, dumper and tool hire for Hertford and nearby villages.',
    intro: [
      'We hire mini diggers, dumpers, landscaping equipment and tools to customers in Hertford from our depot in Hoddesdon.',
      'Tell us what the job involves and we will point you to the right equipment for it.',
    ],
    nearby: ['Hertford Heath', 'Bengeo', 'Ware', 'Bayford'],
    journeyNote: '',
  },
  {
    slug: 'enfield',
    name: 'Enfield',
    county: 'Greater London',
    summary: 'Plant and tool hire for Enfield and north London from our depot in Hoddesdon.',
    intro: [
      'We hire plant and tools to builders, landscapers and homeowners in Enfield from our depot in Hoddesdon, north up the A10.',
      'Tight access is common on London jobs, so tell us the width of the gate or side passage and we will match the machine to it.',
    ],
    nearby: ['Enfield Lock', 'Ponders End', 'Waltham Cross', 'Cheshunt'],
    journeyNote: '',
  },
];

export function getArea(slug: string): Area | null {
  return areas.find((a) => a.slug === slug) ?? null;
}
