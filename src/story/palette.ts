export const SLOT_DEFAULTS = {
  neutral: "var(--foreground)",
  accent: "var(--primary)",
  look: "var(--om-blue)",
  wonder: "var(--om-yellow)",
  danger: "var(--destructive)",
  success: "var(--success)",
  secret: "#a78bfa",
  teal: "#2dd4bf",
  orange: "#fb923c",
  pink: "#f472b6",
} as const;

export type PaletteSlot = keyof typeof SLOT_DEFAULTS;
export type Palette = Partial<Record<PaletteSlot, string>>;
export type PalettePatch = Partial<Record<PaletteSlot, string | null>>;

export function isPaletteSlot(id: string): id is PaletteSlot {
  return Object.hasOwn(SLOT_DEFAULTS, id);
}

export const PALETTE_SLOTS = Object.keys(SLOT_DEFAULTS).filter(isPaletteSlot);
export const HEX_COLOR = /^#[\da-f]{6}$/i;

export function slotFill(slot: PaletteSlot): string {
  return `var(--beat-fill-${slot}, ${SLOT_DEFAULTS[slot]})`;
}

export function slotInk(slot: PaletteSlot): string {
  const base = SLOT_DEFAULTS[slot];
  return `var(--beat-ink-${slot}, ${base.startsWith("#") ? contrastingInk(base) : "var(--background)"})`;
}

function contrastingInk(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const srgb = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000" : "#fff";
}

export function paletteStyle(global: Palette, game?: Palette): Record<string, string> {
  const style: Record<string, string> = {};
  for (const slot of PALETTE_SLOTS) {
    const color = game?.[slot] ?? global[slot];
    if (color) {
      style[`--beat-fill-${slot}`] = color;
      style[`--beat-ink-${slot}`] = contrastingInk(color);
    }
  }
  return style;
}
