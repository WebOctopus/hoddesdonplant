// Small line drawings of hire equipment, shown beside each category in the hire
// menu. Drawn for this site on a 24 by 24 grid, in one style: outlines only, in
// the colour of the text around them (HireIcon.astro sets the stroke).
//
// A category gets its icon from its name: hireIcon() looks for a telling word
// ("rotavator", "sander", "prop" ...), so renaming "Wets Saw" to "Wet Saw" or
// adding "Petrol Strimmer" needs no change here. A name nothing matches gets the
// spanner. To add an icon: draw it in ICONS, then add a line to RULES.

export const ICONS: Record<string, string> = {
  // ---- plant
  digger:
    '<rect x="2" y="17" width="12" height="4" rx="2"/><path d="M4 17v-6h4.5l2.5 3.5V17"/><path d="M10 12.5 14.5 5l5.5 5"/><path d="m20 10 1.2 4h-3.7l1-2.6"/>',
  dumper:
    '<path d="M2 6h9l-1.8 8H4z"/><path d="M11.5 14H21v-3l-3-3h-4.2z"/><circle cx="6.5" cy="18.5" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/><path d="M9 18.5h6"/>',
  roller:
    '<circle cx="7" cy="16" r="5"/><circle cx="7" cy="16" r="1"/><circle cx="18.5" cy="18" r="3"/><path d="M7 11V9h9.5l2.5 6"/><path d="M9.5 9V4h6.5v5"/><path d="M12 16h3.5"/>',

  // ---- gardening
  gardening:
    '<path d="M12 21v-9"/><path d="M12 12c0-3.9-2.6-6-7-6 0 3.9 2.6 6 7 6z"/><path d="M12 15.5c0-3 2.2-5 6-5 0 3-2.2 5-6 5z"/><path d="M6 21h12"/>',
  brush:
    '<rect x="2.5" y="14" width="12" height="4.5" rx="2.25"/><path d="M5 18.5v2.5M8.5 18.5v2.5M12 18.5v2.5"/><path d="M11 14 19 4"/><path d="M17 3.5h4.5"/>',
  rotavator:
    '<circle cx="8" cy="17" r="2.6"/><path d="M8 12v1.4M8 20.6V22M3 17h1.4M11.6 17H13M4.5 13.5l1 1M10.5 19.5l1 1M4.5 20.5l1-1M10.5 14.5l1-1"/><rect x="8" y="6.5" width="6" height="4" rx="1"/><path d="m14 8.5 6-4M18.5 3.5l3 2"/>',
  'turf-cutter':
    '<rect x="10" y="9" width="8" height="6" rx="1"/><path d="m18 10 3.5-5.5"/><circle cx="14" cy="18" r="2"/><path d="M2 20.5h20"/><path d="M9 20.5H5.5A2.5 2.5 0 1 1 8 18"/>',
  'stump-grinder':
    '<path d="M2 21h20"/><path d="M14 21v-5h6v5M14 16h6"/><circle cx="8.5" cy="14" r="4"/><circle cx="8.5" cy="14" r="1"/><path d="M8.5 10 5 4M3 4h4"/><path d="m14 12 1.5-1.5M16 13h2"/>',
  strimmer:
    '<path d="M19 3 7.5 16.5"/><path d="m17 2 4 3"/><path d="m14 7.5 3 2.5"/><path d="M4 15a4.5 4.5 0 0 0 6.5 5"/><path d="m5.5 19-3 2.5"/>',
  'leaf-blower':
    '<rect x="10" y="6" width="9" height="7" rx="2"/><path d="M12.5 6V4h4v2"/><path d="M10 9.5 3 13l1 2.5 6-2"/><path d="M2 19h3M7 20.5h3M3.5 22h2"/>',
  'jet-wash':
    '<rect x="3" y="8" width="7" height="9" rx="1.5"/><path d="M5 8V4h3v4"/><circle cx="6.5" cy="19.5" r="2"/><path d="M10 13c2.5 0 2.5 3 4.5 3"/><path d="m13.5 15.5 5.5-6"/><path d="m20 7.5 1.5-1.5M21 10h1.5M18.5 6.5V5"/>',

  // ---- saws, sanding and cutting
  'floor-sander':
    '<path d="M3.5 20h11v-3a3 3 0 0 0-3-3h-5a3 3 0 0 0-3 3z"/><path d="M11 14 16.5 4"/><path d="M14.5 4h5"/><path d="M13.6 9.2c2.6-.6 4.9.7 4.9 3.1 0 2-1.6 2.9-3.2 2.4"/><path d="M2 22h14"/>',
  'edging-sander':
    '<path d="M4 18a6 6 0 0 1 12 0"/><path d="M2.5 18h15"/><rect x="8" y="6.5" width="4" height="5.5" rx="1"/><path d="M7 12.8 4.5 9.5M13 12.8l2.5-3.3"/><path d="M12 8.5c4 0 4 4.5 8.5 3.5"/><path d="M5 21h10"/>',
  'circular-saw':
    '<circle cx="11" cy="13" r="5.5"/><circle cx="11" cy="13" r="1"/><path d="M4 12a7 7 0 0 1 14 0"/><path d="M14.5 6.5 17 3h4v4.5h-3.5"/><path d="M2 20h20"/>',
  'floor-saw':
    '<rect x="9" y="7" width="9" height="7" rx="1"/><path d="m18 9 4-5"/><circle cx="7" cy="16" r="4.5"/><circle cx="7" cy="16" r="1"/><circle cx="16.5" cy="18.5" r="2"/><path d="M2 21.5h20"/>',
  'tile-bench-cutter':
    '<path d="M2.5 13h19"/><path d="m5 13-2 8M19 13l2 8"/><path d="M8 13a4 4 0 0 1 8 0"/><circle cx="12" cy="13" r="1" fill="currentColor" stroke="none"/><path d="M12 9V5h7v3"/><path d="M6 17h12"/>',
  'cut-off-saw':
    '<circle cx="7.5" cy="14" r="5.5"/><circle cx="7.5" cy="14" r="1"/><path d="M12.5 11.5H19a2 2 0 0 1 2 2v3h-8.2"/><path d="M13.5 11.5c.3-4.5 6.5-4.5 6.8 0"/><path d="M3.5 9.5A6.5 6.5 0 0 1 12 8.6"/>',
  'tile-cutter':
    '<rect x="2" y="14" width="20" height="5.5" rx="1"/><path d="M4 14v-3h16v3"/><rect x="10.5" y="9.5" width="3" height="3" rx=".5"/><path d="m12.5 9.5 4.5-6"/><path d="M12 14v5.5" stroke-dasharray="1.5 1.8"/>',
  'wet-saw':
    '<path d="M4.5 14a6.5 6.5 0 0 1 13 0"/><path d="M11 14h.01"/><rect x="2.5" y="14" width="17" height="5.5" rx="1"/><path d="M5 16.8h12" stroke-dasharray="2 2"/><path d="M20.5 3.5c1.2 1.5 1.9 2.4 1.9 3.4a1.9 1.9 0 0 1-3.8 0c0-1 .7-1.9 1.9-3.4z"/><path d="M19.5 10.5v1.5"/>',
  grinder:
    '<circle cx="7.5" cy="15.5" r="5"/><circle cx="7.5" cy="15.5" r="1"/><path d="M11 11.5 18.3 5a2 2 0 0 1 2.7 2.9L13 14.5"/><path d="M13.5 9.2 11 5.5"/><path d="M2.6 12.6A5.9 5.9 0 0 1 9 9.8"/>',

  // ---- concreting
  'cement-mixer':
    '<path d="M5.5 7.5 14 4l5 8.5-5.5 4.5-7-2.5z"/><path d="m14 4 5 8.5"/><path d="M9.5 15.5V20"/><path d="M5 21h9"/><circle cx="17.5" cy="19.5" r="2"/><path d="M14 19.5h1.5"/>',
  'power-float':
    '<ellipse cx="9" cy="18" rx="7" ry="2.8"/><rect x="7" y="10.5" width="4.5" height="5" rx="1"/><path d="m11.5 12 8.5-8"/><path d="m18.5 2.5 3 3"/><path d="M4.5 18h9"/>',
  'concrete-poker':
    '<rect x="3" y="3.5" width="7" height="6" rx="1.5"/><path d="M5 9.5V11M8 9.5V11"/><path d="M10 6.5c7 0 9 5 4 7.5s-6 3-2.5 5"/><path d="m12 18.2 8.5 1.6-.4 2.2-8.5-1.6z"/>',
  'wacker-plate':
    '<path d="M2 19.5h15l3.5-2.5"/><path d="M5 19.5v-6h9v6"/><path d="M8 13.5v-2h3v2"/><path d="m14 15 6-10.5"/><path d="M18 4h4"/><path d="M3 22.5h2M8 22.5h2M13 22.5h2"/>',

  // ---- access, support and site
  ladder: '<path d="M8 3v18M16 3v18M8 7h8M8 11h8M8 15h8M8 19h8"/>',
  'staging-board':
    '<path d="M2 15.5 6 10h16l-4 5.5z"/><path d="M2 15.5V18h16v-2.5M18 18l4-5.5V10"/><path d="m10 10-4 5.5M14 10l-4 5.5M18 10l-4 5.5"/>',
  'acrow-prop':
    '<path d="M8 3h8M8 21h8"/><path d="M12 3v8"/><rect x="10.5" y="11" width="3" height="10" rx=".5"/><path d="M9 11h6"/><path d="m15 11 2.5-2"/><path d="M12 5.5h.01M12 8h.01"/>',
  trestle:
    '<path d="M3 7h18"/><path d="M7 7 4 21M7 7l3 14M17 7l-3 14M17 7l3 14"/><path d="M5.3 15h3.9M14.8 15h3.9"/>',
  'scaffold-tower':
    '<path d="M6 3v16.5M18 3v16.5"/><path d="M6 3h12M6 7.5h12M6 13.5h12M6 19.5h12"/><path d="m6 13.5 12-6M6 19.5l12-6"/><circle cx="6" cy="21" r="1"/><circle cx="18" cy="21" r="1"/>',
  'strong-boy':
    '<path d="M9 10.5V21M6 21h6"/><rect x="7" y="6.5" width="4" height="4" rx=".5"/><path d="M11 6.5h10.5"/><path d="M13 6.5V3h8.5v3.5M17.2 3v3.5"/>',
  'material-lift':
    '<path d="M8 3v17.5"/><path d="M4 20.5h12"/><path d="M8 10h9"/><rect x="10.5" y="5.5" width="5.5" height="4.5" rx=".5"/><circle cx="8" cy="15.5" r="1.5"/><path d="M9.5 15.5H12"/><path d="M20 16V8M17.5 10.5 20 8l2.5 2.5"/>',
  heater:
    '<rect x="3" y="4.5" width="18" height="7.5" rx="1.5"/><path d="M6 7.2h12M6 9.4h12"/><path d="M12 12v5.5"/><path d="m7 21 5-3.5 5 3.5"/>',
  dehumidifier:
    '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 6.5h8M8 9.5h8"/><path d="M12 12.5c1.5 1.8 2.3 2.8 2.3 3.9a2.3 2.3 0 0 1-4.6 0c0-1.1.8-2.1 2.3-3.9z"/>',
  'laser-level':
    '<rect x="7" y="5" width="7" height="6" rx="1"/><path d="M10.5 11v3"/><path d="m10.5 14-4 7M10.5 14l4 7M10.5 14v7"/><path d="M14 8h8.5" stroke-dasharray="1.8 1.8"/><path d="M10 8h.01"/>',
  transformer:
    '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M9 8V5h6v3"/><circle cx="9.5" cy="14" r="2.5"/><path d="M9.5 14h.01"/><path d="M15 11.5v5M17.5 11.5v5"/>',
  generator:
    '<rect x="3" y="6" width="18" height="13" rx="2"/><circle cx="8.5" cy="12.5" r="3"/><path d="M8.5 12.5h.01"/><path d="m16.5 8.5-2.2 4.3h3.4l-2.2 4.2"/><path d="M6 19v2M18 19v2"/><path d="M10 6V4h4v2"/>',
  'needle-gun':
    '<rect x="8" y="6.5" width="11" height="4.5" rx="1.5"/><path d="M8 7.6H3.5M8 8.8H2.5M8 10H3.5"/><path d="m14 11 1 6h-3.2L11 11"/><path d="M13.5 17c0 3 3.5 3.5 7 3.5"/>',
  'water-pump':
    '<circle cx="10.5" cy="13.5" r="5"/><circle cx="10.5" cy="13.5" r="1.5"/><path d="M10.5 8.5V4.5H16"/><path d="M15.5 13.5H21"/><path d="m7.5 17.6-1.2 3.4M13.5 17.6l1.2 3.4"/><path d="M5 21h11"/><path d="M19 6.5c.9 1.1 1.4 1.8 1.4 2.5a1.4 1.4 0 0 1-2.8 0c0-.7.5-1.4 1.4-2.5z"/>',
  'mag-drill':
    '<rect x="3" y="17" width="8" height="4" rx="1"/><path d="M5 17V4.5h3V17"/><rect x="8" y="5.5" width="8" height="6" rx="1.5"/><path d="M13.5 11.5V14"/><path d="M13.5 14v6.5"/><path d="M12.3 16l2.4 1.2M12.3 18.2l2.4 1.2"/><path d="M16 8.5h4M16 8.5l3.5-2.5M16 8.5l3.5 2.5"/><path d="M2 21.5h20"/>',

  // ---- other common hire kit, for categories added later
  breaker:
    '<path d="M7 4h10"/><path d="M9.5 4v3M14.5 4v3"/><rect x="8.5" y="7" width="7" height="8" rx="1.5"/><path d="M12 15v6"/><path d="M5 21.5h4l1.5-1.5M14 21.5h5"/>',
  drill:
    '<path d="M4 6.5h10a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H4z"/><path d="M16 9.5h3.5M19.5 9.5h2.5"/><path d="M6 12.5 5 20h4.5l.5-7.5"/><path d="M7 6.5v6"/>',
  spanner:
    '<path d="M15.5 4.5a4.5 4.5 0 0 0-4.6 5.9l-6.3 6.3a2 2 0 0 0 2.8 2.8l6.3-6.3a4.5 4.5 0 0 0 5.8-5.8l-2.9 2.9-2.3-.6-.6-2.3z"/>',
};

// The first rule whose word is in the name wins, so the particular comes before
// the general: "stump grinder" before "grinder", "cut off saw" before "saw".
const RULES: [RegExp, keyof typeof ICONS][] = [
  [/strong ?boy/, 'strong-boy'],
  [/astro|brush(?! ?cutter)/, 'brush'],
  [/rot[ao]vator|tiller|cultivator/, 'rotavator'],
  [/turf/, 'turf-cutter'],
  [/stump/, 'stump-grinder'],
  [/strimmer|trimmer|brush ?cutter/, 'strimmer'],
  [/blower/, 'leaf-blower'],
  [/jet ?wash|pressure ?wash|power ?wash/, 'jet-wash'],
  [/edg(e|ing|er)/, 'edging-sander'],
  [/sand/, 'floor-sander'],
  [/floor saw|road saw/, 'floor-saw'],
  [/cut.?off|disc cutter/, 'cut-off-saw'],
  [/wets? saw|wet cut/, 'wet-saw'],
  [/bench/, 'tile-bench-cutter'],
  [/tile/, 'tile-cutter'],
  [/saw/, 'circular-saw'],
  [/grind/, 'grinder'],
  [/mixer/, 'cement-mixer'],
  [/float|trowel/, 'power-float'],
  [/poker|vibrat/, 'concrete-poker'],
  [/wh?acker|compactor|compaction|plate/, 'wacker-plate'],
  [/ladder|steps/, 'ladder'],
  [/young ?man|staging|board/, 'staging-board'],
  [/acrow|prop/, 'acrow-prop'],
  [/band ?stand|trestle/, 'trestle'],
  [/scaffold|tower/, 'scaffold-tower'],
  [/lift|hoist/, 'material-lift'],
  [/heat|red rad/, 'heater'],
  [/dehumidif|dryer|drier/, 'dehumidifier'],
  [/laser|level/, 'laser-level'],
  [/transformer/, 'transformer'],
  [/generator/, 'generator'],
  [/needle|scaler/, 'needle-gun'],
  [/pump/, 'water-pump'],
  [/mag\w* ?drill|magnet/, 'mag-drill'],
  [/drill/, 'drill'],
  [/breaker|jackhammer|kango|demolition/, 'breaker'],
  [/digger|excavator/, 'digger'],
  [/dumper/, 'dumper'],
  [/roller/, 'roller'],
  [/garden|landscap|lawn|hedge/, 'gardening'],
  [/concret|cement/, 'cement-mixer'],
  [/plant/, 'digger'],
];

/** The icon for a category, by its name. Never empty: the spanner stands in for anything unrecognised. */
export function hireIcon(name: string): string {
  const words = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return RULES.find(([pattern]) => pattern.test(words))?.[1] ?? 'spanner';
}
