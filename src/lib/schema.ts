import { site } from '../config/site';
import { areas } from '../data/areas';
import type { SiteDetails } from './site-details';

type Json = Record<string, unknown>;

const businessId = `${site.url}/#business`;

export function businessSchema(site: SiteDetails): Json {
  const hours = site.hours.filter((h) => h.schema);
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    '@id': businessId,
    name: site.name,
    description: site.description,
    url: site.url,
    logo: `${site.url}/brand/logo-square.png`,
    image: `${site.url}/brand/logo-square.png`,
    telephone: site.contact.phoneHref,
    ...(site.contact.email ? { email: site.contact.email } : {}),
    ...(site.establishedYear ? { foundingDate: String(site.establishedYear) } : {}),
    address: {
      '@type': 'PostalAddress',
      streetAddress: site.address.street,
      addressLocality: site.address.town,
      addressRegion: site.address.county,
      postalCode: site.address.postcode,
      addressCountry: 'GB',
    },
    areaServed: areas.map((a) => a.name),
    ...(hours.length > 0
      ? {
          openingHoursSpecification: hours.map((h) => ({
            '@type': 'OpeningHoursSpecification',
            dayOfWeek: h.schema!.day,
            opens: h.schema!.opens,
            closes: h.schema!.closes,
          })),
        }
      : {}),
    ...(site.socials.length > 0 ? { sameAs: site.socials.map((s) => s.href) } : {}),
  };
}

export function breadcrumbSchema(items: { label: string; href: string }[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.label,
      item: new URL(item.href, site.url).href,
    })),
  };
}

// Equipment pages describe a hire service. Google's Product rich results need a
// price, and hire prices are not published, so this uses Service instead.
export function hireServiceSchema(item: {
  name: string;
  description: string;
  path: string;
  image?: string | null;
  category?: string | null;
}): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: `${item.name} hire`,
    serviceType: item.category ? `${item.category} hire` : 'Equipment hire',
    description: item.description,
    url: new URL(item.path, site.url).href,
    ...(item.image ? { image: item.image } : {}),
    provider: { '@id': businessId },
    areaServed: areas.map((a) => a.name),
  };
}

export function articleSchema(post: {
  title: string;
  description: string;
  slug: string;
  image?: string | null;
  published: string | null;
  modified: string | null;
  author: string;
}): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    mainEntityOfPage: `${site.url}/blog/${post.slug}`,
    ...(post.image ? { image: post.image } : {}),
    ...(post.published ? { datePublished: post.published } : {}),
    ...(post.modified ? { dateModified: post.modified } : {}),
    author: { '@type': 'Organization', name: post.author },
    publisher: { '@id': businessId },
  };
}
