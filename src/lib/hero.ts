// The home page slider: the images an editor chose at /admin/slider
// (public.hero_slides, SG-20261217-01). Read with the publishable key, so only
// published images come back.

import { getSupabase, publicFileUrl } from './supabase';

export interface HeroSlide {
  id: string;
  /** About 2000 px wide, for computers. */
  src: string;
  /** About 1280 px wide, for phones. Null for an image added without one. */
  srcSmall: string | null;
  /** Which part of the image stays in view when the screen crops it. */
  focus: 'left' | 'centre' | 'right';
}

const BUCKET = 'hire-images';
/** The most images the slider plays. The editor allows the same number. */
const MAX_SLIDES = 8;

/**
 * The published slider images, in order. Empty when there are none, when
 * Supabase is not connected, or when the read fails: the home page then shows
 * its built-in photo.
 */
export async function listHeroSlides(): Promise<HeroSlide[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('hero_slides')
    .select('id, path, path_small, focus')
    .eq('status', 'published')
    .order('sort_order')
    .order('id')
    .limit(MAX_SLIDES);
  if (error) {
    console.error('listHeroSlides failed:', error.message);
    return [];
  }
  const slides: HeroSlide[] = [];
  for (const row of (data ?? []) as { id: string; path: string; path_small: string | null; focus: string }[]) {
    const src = publicFileUrl(BUCKET, row.path);
    if (!src) continue;
    slides.push({
      id: row.id,
      src,
      srcSmall: row.path_small ? publicFileUrl(BUCKET, row.path_small) : null,
      focus: row.focus === 'left' || row.focus === 'centre' ? row.focus : 'right',
    });
  }
  return slides;
}
