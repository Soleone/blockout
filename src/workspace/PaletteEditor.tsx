import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  HEX_COLOR,
  PALETTE_SLOTS,
  type Palette,
  type PaletteSlot,
  SLOT_DEFAULTS,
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
  const [draft, setDraft] = useState<Palette>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const changed = PALETTE_SLOTS.filter(
    (slot) => draft[slot] !== undefined && draft[slot].trim() !== (palette[slot] ?? ""),
  );
  const invalid = (slot: PaletteSlot) =>
    Boolean(draft[slot]?.trim() && !HEX_COLOR.test(draft[slot].trim()));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !changed.length || changed.some(invalid)) return;
    setError(undefined);
    setBusy(true);
    try {
      const saved = await updatePalette(
        gameId,
        Object.fromEntries(changed.map((slot) => [slot, draft[slot]?.trim() || null])),
      );
      onSave(saved);
      setDraft({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save palette");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void save(event)}>
      <FieldGroup>
        {PALETTE_SLOTS.map((slot) => {
          const value = draft[slot] ?? palette[slot] ?? "";
          const base = inherited?.[slot] ?? SLOT_DEFAULTS[slot];
          const swatch = HEX_COLOR.test(value.trim()) ? value.trim() : base;
          return (
            <Field key={slot} orientation="horizontal" data-invalid={invalid(slot)}>
              <svg aria-hidden viewBox="0 0 20 20" className="size-5 shrink-0">
                <circle cx="10" cy="10" r="9" fill={swatch} className="stroke-border" />
              </svg>
              <FieldLabel htmlFor={`palette-${slot}`}>
                {slot[0].toUpperCase() + slot.slice(1)}
              </FieldLabel>
              <Input
                id={`palette-${slot}`}
                className="w-28"
                value={value}
                placeholder={inherited ? "Inherited" : "Default"}
                disabled={busy}
                aria-invalid={invalid(slot)}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => {
                  const next = event.target.value;
                  setDraft((previous) => ({ ...previous, [slot]: next }));
                }}
              />
            </Field>
          );
        })}
      </FieldGroup>
      {changed.some(invalid) ? (
        <p className="text-sm text-destructive">Use six-digit hex colors, like #A78BFA.</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy || !changed.length || changed.some(invalid)}>
        {busy ? "Saving…" : "Save palette"}
      </Button>
    </form>
  );
}
