/**
 * Tamil-capable font fallback tail. Always appended to the user's chosen
 * font stack so Tamil glyphs never render as tofu boxes, while Latin
 * characters still use the selected family.
 */
export const TAMIL_FONT_TAIL =
  '"Noto Sans Tamil","Noto Serif Tamil","Latha","Nirmala UI",sans-serif';
