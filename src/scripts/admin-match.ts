// Suggests which piece of equipment each photo belongs to, from its file name.
//
// 1. Exact: the name is the equipment's web address ("3-ton-dumper.jpg"), or the
//    web address and a number for later photos ("3-ton-dumper-2.jpg").
// 2. Suggested: the name and the equipment share a tonnage ("3T", "3 ton",
//    "3-tonne", "3000kg") and words such as the type, make or model
//    ("3T-Dumper-Front.jpg" -> "3 Ton Front Tip Dumper").
// 3. Choose: two or more pieces of equipment fit equally well, so the editor picks.
// Nothing is attached until the editor has seen every suggestion and pressed
// the button, so a wrong guess costs a change in a drop-down, not a fix later.

export interface MatchPhoto {
  id: string;
  file_name: string;
}

export interface MatchProduct {
  id: string;
  slug: string;
  title: string;
  make: string | null;
  model: string | null;
}

export type Reason = 'exact' | 'suggested' | 'choose' | 'none';

export interface PhotoMatch {
  photo: MatchPhoto;
  reason: Reason;
  /** The equipment picked for it, or null when the editor has to choose. */
  productId: string | null;
  /** Equally good fits, best first ('choose' only). */
  candidates: string[];
  /** Position among the photos for that equipment: "-2" in the name makes it 2. */
  order: number;
  /** What the suggestion rests on, in words: "3 tonnes, dumper, front". */
  because: string;
}

const IMAGE_EXTENSIONS = /(\.(jpe?g|png|webp|gif|heic|heif|avif|tiff?|bmp))+$/i;

// Words that say nothing about which machine it is.
const IGNORE = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'img', 'image', 'images', 'photo', 'photos', 'pic', 'picture', 'dsc', 'copy',
  'final', 'edited', 'edit', 'new', 'hire', 'hires', 'for', 'the', 'and', 'with', 'of', 'to', 'in', 'web',
  'small', 'large', 'medium', 'thumb', 'thumbnail', 'main', 'plant', 'hoddesdon', 'scaled', 'version',
]);

// Different words for the same thing.
const SAME: Record<string, string> = {
  excavator: 'digger',
  digger: 'digger',
  track: 'tracked',
  tracks: 'tracked',
  high: 'hi',
  hitip: 'hi',
  skid: 'skid',
  swivelling: 'swivel',
};

/** The name without its image extensions, lower case: "9T-Dumper.jpg.webp" -> "9t-dumper". */
export function baseName(fileName: string): string {
  return fileName.trim().toLowerCase().replace(IMAGE_EXTENSIONS, '').replace(/\.[a-z0-9]{1,5}$/, '');
}

interface Signature {
  weights: Set<string>;
  words: Set<string>;
  codes: Set<string>;
}

/** Tonnages, plain words and model codes found in a piece of text. */
export function signature(text: string): Signature {
  let s = ` ${text.toLowerCase()} `;
  const weights = new Set<string>();
  const unit = '(?:t|tn|ton|tons|tonne|tonnes)(?![a-z])';

  // "1-5-tonne" (a web address for "1.5 tonne") means 1.5.
  s = s.replace(new RegExp(`(\\d+)[-_](\\d{1,2})[-_]?${unit}`, 'g'), '$1.$2t');
  s = s.replace(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*[-_]?\\s*${unit}`, 'g'), (_, n: string) => {
    weights.add(String(Number(n.replace(',', '.'))));
    return ' ';
  });
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*[-_]?\s*(?:kg|kgs|kilo|kilos)(?![a-z])/g, (_, n: string) => {
    // "1,000kg" is a thousand; "1,5kg" would be one and a half.
    const value = /,\d{3}$/.test(n) ? n.replace(',', '') : n.replace(',', '.');
    weights.add(String(Number(value) / 1000));
    return ' ';
  });

  const words = new Set<string>();
  const codes = new Set<string>();
  for (const raw of s.split(/[^a-z0-9]+/)) {
    if (!raw || IGNORE.has(raw) || /^\d+$/.test(raw)) continue;
    if (/\d/.test(raw) && /[a-z]/.test(raw)) {
      codes.add(raw); // a model code such as kx016 or u10
      continue;
    }
    if (raw.length < 2) continue;
    let word = raw.length > 3 && raw.endsWith('s') && !raw.endsWith('ss') ? raw.slice(0, -1) : raw;
    word = SAME[word] ?? word;
    if (!IGNORE.has(word)) words.add(word);
  }
  return { weights, words, codes };
}

function productSignature(p: MatchProduct): Signature {
  return signature([p.title, p.make ?? '', p.model ?? '', p.slug].join(' '));
}

const tonnes = (w: string) => `${w} ${w === '1' ? 'tonne' : 'tonnes'}`;

/** How well a photo fits a piece of equipment, and why. 0 means it does not fit. */
function score(photo: Signature, product: Signature): { points: number; because: string[] } {
  const because: string[] = [];
  let points = 0;
  let weightMatch = false;

  if (photo.weights.size && product.weights.size) {
    const shared = [...photo.weights].filter((w) => product.weights.has(w));
    if (!shared.length) return { points: 0, because }; // a different size of machine
    points += 10;
    weightMatch = true;
    because.push(...shared.map(tonnes));
  }
  const codes = [...photo.codes].filter((c) => product.codes.has(c));
  const words = [...photo.words].filter((w) => product.words.has(w));
  points += codes.length * 5 + words.length;
  because.push(...codes.map((c) => c.toUpperCase()), ...words);

  // A photo that names a type ("3T-Digger") must share a word or code with the equipment.
  if (weightMatch && (photo.words.size || photo.codes.size) && !codes.length && !words.length) return { points: 0, because };
  // Without a tonnage, a model code or two shared words are needed.
  if (!weightMatch && !codes.length && words.length < 2) return { points: 0, because };
  return { points, because };
}

/** One entry per photo, exact matches first, then suggestions, choices and the rest. */
export function suggestMatches(photos: MatchPhoto[], products: MatchProduct[]): PhotoMatch[] {
  const bySlug = new Map(products.map((p) => [p.slug, p]));
  const signatures = new Map(products.map((p) => [p.id, productSignature(p)]));
  const results: PhotoMatch[] = [];

  for (const photo of photos) {
    const base = baseName(photo.file_name);

    // 1. Exact web address, or web address and a number. An exact address wins,
    //    so "dumper-2.jpg" goes to equipment called dumper-2 if there is one.
    let exact = bySlug.get(base);
    let order = 1;
    if (!exact) {
      const numbered = base.match(/^(.+)-(\d{1,2})$/);
      if (numbered && bySlug.has(numbered[1]!)) {
        exact = bySlug.get(numbered[1]!);
        order = Number(numbered[2]);
      }
    }
    if (exact) {
      results.push({ photo, reason: 'exact', productId: exact.id, candidates: [exact.id], order, because: 'its web address' });
      continue;
    }

    // 2. and 3. Tonnage and words.
    const sig = signature(base);
    const ranked = products
      .map((p) => ({ id: p.id, ...score(sig, signatures.get(p.id)!) }))
      .filter((r) => r.points > 0)
      .sort((a, b) => b.points - a.points);
    const best = ranked[0];
    if (!best) {
      results.push({ photo, reason: 'none', productId: null, candidates: [], order: 1000, because: '' });
      continue;
    }
    const tied = ranked.filter((r) => r.points === best.points);
    if (tied.length === 1) {
      results.push({ photo, reason: 'suggested', productId: best.id, candidates: [best.id], order: 1000, because: best.because.join(', ') });
    } else {
      results.push({
        photo,
        reason: 'choose',
        productId: null,
        candidates: tied.map((r) => r.id),
        order: 1000,
        because: best.because.join(', '),
      });
    }
  }

  const rank: Record<Reason, number> = { exact: 0, suggested: 1, choose: 2, none: 3 };
  return results.sort(
    (a, b) => rank[a.reason] - rank[b.reason] || a.photo.file_name.localeCompare(b.photo.file_name, 'en', { numeric: true }),
  );
}
