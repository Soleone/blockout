import { Lightbulb, LightbulbOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";

export function CameraModeToggle({
  mode,
  onChange,
  scopeSuffix = "",
  tooltipSide = "top",
}: {
  mode: "above" | "walk";
  onChange: (mode: "above" | "walk") => void;
  scopeSuffix?: string;
  tooltipSide?: "top" | "bottom";
}) {
  return (
    <ButtonGroup aria-label="Camera mode">
      <HotkeyTooltip label={`Overview camera${scopeSuffix}`} shortcut="v" side={tooltipSide}>
        <Button
          variant={mode === "above" ? "default" : "outline"}
          size="sm"
          aria-pressed={mode === "above"}
          onClick={() => onChange("above")}
        >
          From above
        </Button>
      </HotkeyTooltip>
      <HotkeyTooltip label={`Walk through route${scopeSuffix}`} shortcut="v" side={tooltipSide}>
        <Button
          variant={mode === "walk" ? "default" : "outline"}
          size="sm"
          aria-pressed={mode === "walk"}
          onClick={() => onChange("walk")}
        >
          Walk it
        </Button>
      </HotkeyTooltip>
    </ButtonGroup>
  );
}

export function LightToggleButton({
  lit,
  onToggle,
  scopeSuffix = "",
  shortcut,
  tooltipSide = "top",
}: {
  lit: boolean;
  onToggle: () => void;
  scopeSuffix?: string;
  shortcut?: string;
  tooltipSide?: "top" | "bottom";
}) {
  const label = `${lit ? "Lighting on" : "Lighting off"}${scopeSuffix}`;
  return (
    <HotkeyTooltip label={label} shortcut={shortcut} side={tooltipSide}>
      <Button
        variant={lit ? "default" : "outline"}
        size="icon-sm"
        aria-pressed={lit}
        aria-label={lit ? "Turn lighting off" : "Turn lighting on"}
        onClick={onToggle}
      >
        {lit ? <Lightbulb className="fill-current/25" /> : <LightbulbOff className="opacity-70" />}
      </Button>
    </HotkeyTooltip>
  );
}
