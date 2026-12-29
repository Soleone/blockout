import { Check, ChevronDown, RotateCcw } from "lucide-react";
import { useState } from "react";
import { InlineEdit } from "@/components/InlineEdit.tsx";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  PALETTE_SLOTS,
  type Palette,
  type PaletteEntryPatch,
  type PaletteSlot,
  resolveSlotName,
  resolveSlotToken,
  SLOT_DEFAULTS,
  THEME_TOKEN_IDS,
  THEME_TOKENS,
  type ThemeToken,
} from "../story/palette.ts";
import { updatePalette } from "./api.ts";

export function PaletteEditor({
  gameId,
  palette,
  inherited,
  onSave,
}: {
  gameId: string | null;
  palette: Palette;
  inherited?: Palette;
  onSave: (palette: Palette) => void;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [openSlot, setOpenSlot] = useState<PaletteSlot | null>(null);

  async function patchSlot(slot: PaletteSlot, patch: PaletteEntryPatch | null) {
    if (busy) return;
    setError(undefined);
    setBusy(true);
    try {
      const saved = await updatePalette(gameId, { [slot]: patch });
      onSave(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save palette");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Current theme preview</span>
          <span>Click a name to rename</span>
        </div>
        <svg
          viewBox="0 0 200 10"
          preserveAspectRatio="none"
          aria-hidden
          className="block h-2.5 w-full overflow-hidden rounded-full"
        >
          {PALETTE_SLOTS.map((slot, index) => {
            const token = resolveSlotToken(slot, inherited, palette);
            return (
              <rect
                key={slot}
                x={index * 20}
                y={0}
                width={20}
                height={10}
                fill={THEME_TOKENS[token].fill}
              />
            );
          })}
        </svg>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <ul className="divide-y divide-border border-y border-border">
        {PALETTE_SLOTS.map((slot, index) => {
          const entry = palette[slot];
          const baseToken = resolveSlotToken(slot, inherited);
          const baseName = resolveSlotName(slot, inherited);
          const token = entry?.token ?? baseToken;
          const name = entry?.name ?? baseName;
          const tokenMeta = THEME_TOKENS[token];
          const hasOverride = Boolean(entry?.token || entry?.name);
          const hasTokenOverride = Boolean(entry?.token);

          return (
            <li key={slot} className="flex items-center gap-2.5 py-2">
              <svg viewBox="0 0 24 24" aria-hidden className="size-6 shrink-0">
                <circle cx="12" cy="12" r="11" fill={tokenMeta.fill} />
                <text
                  x="12"
                  y="16"
                  textAnchor="middle"
                  fill={tokenMeta.ink}
                  className="text-xs font-semibold"
                >
                  {index + 1}
                </text>
              </svg>

              <div className="min-w-0 flex-1 text-sm font-medium">
                <InlineEdit
                  value={name}
                  placeholder={baseName}
                  disabled={busy}
                  ariaLabel={`Rename ${name} beat slot`}
                  onSave={(next) => {
                    const clean = next.trim();
                    const nextName = !clean || clean === baseName ? null : clean;
                    return patchSlot(slot, { name: nextName });
                  }}
                />
              </div>

              <Popover
                open={openSlot === slot}
                onOpenChange={(nextOpen) => setOpenSlot(nextOpen ? slot : null)}
              >
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      variant={hasTokenOverride ? "outline" : "ghost"}
                      size="xs"
                      disabled={busy}
                      aria-label={`Choose theme token for ${name}`}
                      title={
                        hasTokenOverride
                          ? `Theme token: ${tokenMeta.label}`
                          : inherited
                            ? `Inherited from global (${tokenMeta.label})`
                            : `Default (${tokenMeta.label})`
                      }
                    >
                      <svg aria-hidden viewBox="0 0 12 12" className="size-3 shrink-0">
                        <circle
                          cx="6"
                          cy="6"
                          r="5"
                          fill={tokenMeta.fill}
                          className="stroke-border"
                        />
                      </svg>
                      <span className={!hasTokenOverride ? "text-muted-foreground" : undefined}>
                        {tokenMeta.label}
                      </span>
                      <ChevronDown className="size-3 opacity-60" />
                    </Button>
                  }
                />
                <PopoverContent align="end" className="w-60">
                  <div className="px-1 pb-1.5 text-xs font-medium text-muted-foreground">
                    Theme token for {name}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {THEME_TOKEN_IDS.map((candidate: ThemeToken) => {
                      const meta = THEME_TOKENS[candidate];
                      const selected = candidate === token;
                      return (
                        <button
                          key={candidate}
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setOpenSlot(null);
                            const nextToken = candidate === baseToken ? null : candidate;
                            void patchSlot(slot, { token: nextToken });
                          }}
                          className={cn(
                            "flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            selected && "bg-accent font-medium text-accent-foreground",
                          )}
                        >
                          <svg aria-hidden viewBox="0 0 14 14" className="size-3.5 shrink-0">
                            <circle
                              cx="7"
                              cy="7"
                              r="6"
                              fill={meta.fill}
                              className="stroke-border"
                            />
                          </svg>
                          <span className="min-w-0 flex-1 truncate">{meta.label}</span>
                          {selected ? <Check className="size-3 shrink-0" /> : null}
                        </button>
                      );
                    })}
                  </div>
                  {hasTokenOverride ? (
                    <div className="mt-1.5 border-t border-border pt-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setOpenSlot(null);
                          void patchSlot(slot, { token: null });
                        }}
                        className="flex w-full items-center justify-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                      >
                        <RotateCcw className="size-3" />
                        {inherited
                          ? `Inherit global (${THEME_TOKENS[baseToken].label})`
                          : `Reset to default (${THEME_TOKENS[SLOT_DEFAULTS[slot].token].label})`}
                      </button>
                    </div>
                  ) : null}
                </PopoverContent>
              </Popover>

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={busy || !hasOverride}
                aria-label={
                  inherited ? `Reset ${name} to global palette` : `Reset ${name} to default`
                }
                title={inherited ? "Reset slot to global" : "Reset slot to default"}
                className={cn(!hasOverride && "invisible")}
                onClick={() => void patchSlot(slot, null)}
              >
                <RotateCcw className="size-3.5" />
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
