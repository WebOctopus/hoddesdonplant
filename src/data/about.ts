// The About us text the client supplied on 28 December 2026, word for word. The
// live text is in public.site_details and is changed in the editor (/admin/about);
// this copy shows only if that cannot be read.

export const aboutIntro = 'A family-run hire depot that has been part of Hoddesdon since 1976.';

const paragraphs = [
  'In 1976, forward thinking entrepreneur Gerry Butler launched Hoddesdon Plant Hire - creating a renowned plant and tool hire company serving Hoddesdon alongside the surrounding home counties and North London. His pledge was to create a family-run business which would remain true to its core value of prioritising customer service.',
  'Over fifty years later and despite the industry evolving, our commitment to delivering the highest standard of customer care remains the same - never losing sight of those who rely on us.',
  'And, as the construction industry has evolved and modernised, Hoddesdon Plant Hire has continued to grow over five-generations as a family business and is now led by Gerry’s daughter, Annette.',
  'From humble beginnings, Hoddesdon Plant Hire has transformed beyond recognition to the modern day - offering a vast range of plant and tool hire from diggers and dumpers, hydraulic breakers, garden machinery and an extensive range of small tools.',
  'And if it’s not on our site, get in touch and we will do our best to help you.',
  'Fifty years on and today’s pledge remains the same - Hoddesdon Plant Hire continues to run on traditional values with the key principle of customer care remaining throughout.',
];

export const aboutHtml = paragraphs.map((p) => `<p>${p}</p>`).join('');
