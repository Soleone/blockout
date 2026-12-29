import { type PaletteSlot, slotFill, slotInk, THEME_TOKENS, type ThemeToken } from "./palette.ts";

/** Numbered or plain colored circle matching the active beat palette or a previewed theme token. */
export function BeatDot({
  slot,
  token,
  label,
}: {
  slot?: PaletteSlot;
  token?: ThemeToken;
  label?: number;
}) {
  const fill = token ? THEME_TOKENS[token].fill : slotFill(slot ?? "neutral");
  const ink = token ? THEME_TOKENS[token].ink : slotInk(slot ?? "neutral");
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={label ? "size-6 shrink-0" : "size-3 shrink-0"}>
      <circle cx="12" cy="12" r="12" fill={fill} />
      {label ? (
        <text x="12" y="16.5" textAnchor="middle" fill={ink} className="text-xs font-semibold">
          {label}
        </text>
      ) : null}
    </svg>
  );
}
