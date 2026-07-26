/**
 * Prometheus design tokens — single source of truth for color, radius, type.
 *
 * Rules (from the taste-skill audit):
 *  - ONE accent: green. Everything interactive or highlighted uses it.
 *    Exceptions are SEMANTIC only: amber = caution/injury, red = destructive,
 *    muscle-group colors = data encoding.
 *  - THREE radii: control (inputs, chips, buttons), card, sheet. Nothing else.
 *  - Off-black surfaces, never pure #000 on large areas.
 */

export const T = {
  // Surfaces (darkest → lightest)
  bg:      '#0d0d0d',
  surface: '#161616',
  surface2:'#1d1d1d',
  border:  '#252525',
  modal:   '#111111',

  // Text
  text:    '#ffffff',
  dim:     '#8a8a8a',
  faint:   '#5a5a5a',
  ghost:   '#484848',

  // THE accent
  accent:      '#22c55e',
  accentBg:    '#22c55e18',
  accentBorder:'#22c55e55',
  onAccent:    '#052e12',   // near-black green, not pure black

  // Semantic only — never decorative
  caution:  '#f59e0b',
  danger:   '#ef4444',

  // Radii — the only three allowed
  rControl: 10,
  rCard:    16,
  rSheet:   22,
} as const;
