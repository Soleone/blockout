export const THEME_TOKENS = {
  foreground: { label: "Foreground", fill: "var(--foreground)", ink: "var(--background)" },
  muted: { label: "Muted", fill: "var(--muted-foreground)", ink: "var(--background)" },
  accent: { label: "Accent", fill: "var(--primary)", ink: "var(--primary-foreground)" },
  blue: { label: "Blue", fill: "var(--om-blue)", ink: "var(--background)" },
  cyan: { label: "Cyan", fill: "var(--om-cyan)", ink: "var(--background)" },
  green: { label: "Green", fill: "var(--success)", ink: "var(--background)" },
  yellow: { label: "Yellow", fill: "var(--warning)", ink: "var(--background)" },
  orange: { label: "Orange", fill: "var(--om-orange)", ink: "var(--background)" },
  red: { label: "Red", fill: "var(--destructive)", ink: "var(--destructive-foreground)" },
  magenta: { label: "Magenta", fill: "var(--om-magenta)", ink: "var(--background)" },
  brown: { label: "Brown", fill: "var(--om-brown)", ink: "var(--background)" },
} as const;

export type ThemeToken = keyof typeof THEME_TOKENS;

export function isThemeToken(id: string): id is ThemeToken {
  return Object.hasOwn(THEME_TOKENS, id);
}

export const THEME_TOKEN_IDS = Object.keys(THEME_TOKENS).filter(isThemeToken);

export const SLOT_DEFAULTS = {
  neutral: { name: "Neutral", token: "foreground" },
  accent: { name: "Key beat", token: "accent" },
  look: { name: "Explore", token: "blue" },
  wonder: { name: "Reveal", token: "yellow" },
  danger: { name: "Danger", token: "red" },
  success: { name: "Relief", token: "green" },
  secret: { name: "Secret", token: "magenta" },
  teal: { name: "Traversal", token: "cyan" },
  orange: { name: "Tension", token: "orange" },
  pink: { name: "Story", token: "muted" },
} as const satisfies Record<string, { name: string; token: ThemeToken }>;

export type PaletteSlot = keyof typeof SLOT_DEFAULTS;

export interface PaletteEntry {
  token?: ThemeToken;
  name?: string;
}

export type Palette = Partial<Record<PaletteSlot, PaletteEntry>>;

export interface PaletteEntryPatch {
  token?: ThemeToken | null;
  name?: string | null;
}

export type PalettePatch = Partial<Record<PaletteSlot, PaletteEntryPatch | ThemeToken | null>>;

export function isPaletteSlot(id: string): id is PaletteSlot {
  return Object.hasOwn(SLOT_DEFAULTS, id);
}

export const PALETTE_SLOTS = Object.keys(SLOT_DEFAULTS).filter(isPaletteSlot);

export function normalizePalette(raw: unknown): Palette {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Palette = {};
  for (const [slot, value] of Object.entries(raw)) {
    if (!isPaletteSlot(slot)) continue;
    if (typeof value === "string") {
      if (isThemeToken(value)) result[slot] = { token: value };
      continue;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const rawEntry = value as Record<string, unknown>;
    const entry: PaletteEntry = {};
    if (typeof rawEntry.token === "string" && isThemeToken(rawEntry.token)) {
      entry.token = rawEntry.token;
    }
    if (typeof rawEntry.name === "string" && rawEntry.name.trim()) {
      entry.name = rawEntry.name.trim();
    }
    if (entry.token || entry.name) result[slot] = entry;
  }
  return result;
}

export function resolveSlotToken(slot: PaletteSlot, global?: Palette, game?: Palette): ThemeToken {
  return game?.[slot]?.token ?? global?.[slot]?.token ?? SLOT_DEFAULTS[slot].token;
}

export function resolveSlotName(slot: PaletteSlot, global?: Palette, game?: Palette): string {
  return game?.[slot]?.name ?? global?.[slot]?.name ?? SLOT_DEFAULTS[slot].name;
}

export function stopSlot(kind?: "main" | "secret" | "shortcut"): PaletteSlot {
  if (kind === "secret") return "secret";
  if (kind === "shortcut") return "success";
  return "neutral";
}

export function slotFill(slot: PaletteSlot): string {
  return `var(--beat-fill-${slot}, ${THEME_TOKENS[SLOT_DEFAULTS[slot].token].fill})`;
}

export function slotInk(slot: PaletteSlot): string {
  return `var(--beat-ink-${slot}, ${THEME_TOKENS[SLOT_DEFAULTS[slot].token].ink})`;
}

export function paletteStyle(global: Palette, game?: Palette): Record<string, string> {
  const style: Record<string, string> = {};
  for (const slot of PALETTE_SLOTS) {
    const token = game?.[slot]?.token ?? global[slot]?.token;
    if (token && isThemeToken(token)) {
      style[`--beat-fill-${slot}`] = THEME_TOKENS[token].fill;
      style[`--beat-ink-${slot}`] = THEME_TOKENS[token].ink;
    }
  }
  return style;
}
