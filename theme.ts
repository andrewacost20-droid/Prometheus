/**
 * Prometheus design tokens — "Quench" direction.
 *
 * Single source of truth for color, radius, spacing, tap targets, and type.
 * Both light and dark are first-class; call `theme(scheme)` to get one set.
 *
 * Rules this encodes:
 *  - ONE accent (forged ember). Semantic exceptions only: caution, danger,
 *    positive/negative for trends, and the muscle-group data colors.
 *  - EXACTLY three radii: control, card, sheet.
 *  - Every surface is a flat fill — no gradients, no blur required.
 */

export const radius  = { control: 8, card: 14, sheet: 22 };
export const density = { cardPad: 18, stackGap: 12, hairline: 1, labelTracking: 1.2 };
export const space   = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40 };
export const tap     = { min: 44, primary: 58, setRow: 56, stepper: 46 };

const light = {
  bg: '#F4F5F6', surface1: '#ECEEF0', surface2: '#E1E4E7', border: '#CDD2D6',
  textPrimary: '#16191C', textSecondary: '#4E555B', textMuted: '#7A828A',
  accent: '#C03A12', accentOn: '#FBF6F3', accentBg: '#FBEAE3', accentBorder: '#EFC4B1',
  caution: '#7A5C10', cautionBg: '#F5EED8', danger: '#A02622',
  positive: '#2A6A4A', positiveBg: '#DFEDE6', negative: '#A02622', negativeBg: '#F7E2E1',
  scrim: 'rgba(22,25,28,0.45)',
  muscle:   { push: '#7E5138', pull: '#4E6B7C', legs: '#5B6E46', core: '#6C5B7B' },
  muscleBg: { push: '#F0E6E0', pull: '#E3EAEE', legs: '#E7EBE0', core: '#EBE5F0' },
};

const dark = {
  bg: '#15181A', surface1: '#1E2225', surface2: '#282D31', border: '#373D42',
  textPrimary: '#EDF1F3', textSecondary: '#A5AFB6', textMuted: '#78818A',
  accent: '#FF7043', accentOn: '#15181A', accentBg: '#331A11', accentBorder: '#5C2C1B',
  caution: '#E0A63A', cautionBg: '#322810', danger: '#FF5F52',
  positive: '#66C795', positiveBg: '#142E24', negative: '#FF7A6B', negativeBg: '#331A18',
  scrim: 'rgba(0,0,0,0.60)',
  muscle:   { push: '#CB9C7B', pull: '#90B2C5', legs: '#A4B87A', core: '#B4A1C6' },
  muscleBg: { push: '#2C2521', pull: '#1F272C', legs: '#24291F', core: '#282431' },
};

const NUM = { fontFamily: 'Archivo_800ExtraBold', fontVariant: ['tabular-nums'] as const };

export const type = {
  display:  { fontFamily: 'Archivo_800ExtraBold', fontSize: 34, lineHeight: 37, letterSpacing: -0.85 },
  title:    { fontFamily: 'Archivo_800ExtraBold', fontSize: 21, lineHeight: 23, letterSpacing: -0.20 },
  subtitle: { fontFamily: 'Archivo_800ExtraBold', fontSize: 17, lineHeight: 19 },
  body:     { fontSize: 14, lineHeight: 20 },
  bodySm:   { fontSize: 13, lineHeight: 19 },
  label:    { fontFamily: 'Archivo_600SemiBold', fontSize: 10, lineHeight: 10, letterSpacing: 1.4 },
  labelLg:  { fontFamily: 'Archivo_800ExtraBold', fontSize: 12, lineHeight: 12, letterSpacing: 1.9 },
  numHero:  { ...NUM, fontSize: 34, lineHeight: 34, letterSpacing: -0.35 },
  numLg:    { ...NUM, fontSize: 26, lineHeight: 26 },
  numMd:    { ...NUM, fontSize: 19, lineHeight: 19 },
  numSm:    { fontFamily: 'Archivo_600SemiBold', fontVariant: ['tabular-nums'] as const, fontSize: 12, lineHeight: 12 },
};

export type Scheme = 'light' | 'dark';

export const theme = (scheme: Scheme) => ({
  colors: scheme === 'dark' ? dark : light,
  radius, density, space, tap, type,
});

/** Convenience for modules that just need one palette. */
export const palette = (scheme: Scheme) => (scheme === 'dark' ? dark : light);

// ---------------------------------------------------------------------------
// UI palette — the shape the screens consume.
//
// Screens were written against short names (BG, SURF, GREEN…). Rather than
// rename hundreds of references, map the Quench tokens onto that shape once.
// Both schemes produce the same keys, so every screen works in light and dark.
// ---------------------------------------------------------------------------

export interface UiPalette {
  BG: string; SURF: string; SURF2: string; SURFACE: string; MODAL: string;
  ACTIVE: string; BORDER: string;
  TEXT: string; DIM: string; DIM2: string; GHOST: string; BODY: string;
  GREEN: string; GREEN_BG: string; GREEN_BD: string; ON_ACCENT: string;
  RED: string; CAUTION: string; CAUTION_BG: string;
  SCRIM: string; INPUT: string; STEPPER: string;
}

function toUi(c: typeof light): UiPalette {
  return {
    BG: c.bg, SURF: c.surface1, SURF2: c.surface2, SURFACE: c.surface1, MODAL: c.surface1,
    ACTIVE: c.accentBg, BORDER: c.border,
    TEXT: c.textPrimary, DIM: c.textMuted, DIM2: c.textSecondary,
    GHOST: c.textMuted, BODY: c.textSecondary,
    GREEN: c.accent, GREEN_BG: c.accentBg, GREEN_BD: c.accentBorder, ON_ACCENT: c.accentOn,
    RED: c.danger, CAUTION: c.caution, CAUTION_BG: c.cautionBg,
    SCRIM: c.scrim, INPUT: c.bg, STEPPER: c.surface2,
  };
}

export const UI_LIGHT = toUi(light);
export const UI_DARK  = toUi(dark);
