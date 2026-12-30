import {
  Eye,
  EyeOff,
  Lightbulb,
  LightbulbOff,
  type LucideIcon,
  MapPin,
  MapPinOff,
  Rotate3d,
  Route,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";

type TooltipSide = "top" | "bottom";

export function CameraModeToggle({
  mode,
  onChange,
  scopeSuffix = "",
  tooltipSide = "top",
  children,
}: {
  /** Undefined while another way of moving, passed as children, is active. */
  mode: "above" | "walk" | undefined;
  onChange: (mode: "above" | "walk") => void;
  scopeSuffix?: string;
  tooltipSide?: TooltipSide;
  children?: ReactNode;
}) {
  return (
    <ButtonGroup aria-label="Camera mode">
      <HotkeyTooltip label={`From above${scopeSuffix}`} shortcut="v" side={tooltipSide}>
        <Button
          variant={mode === "above" ? "default" : "outline"}
          size="icon"
          aria-label="From above"
          aria-pressed={mode === "above"}
          onClick={() => onChange("above")}
        >
          <Rotate3d />
        </Button>
      </HotkeyTooltip>
      <HotkeyTooltip label={`Walk the route${scopeSuffix}`} shortcut="v" side={tooltipSide}>
        <Button
          variant={mode === "walk" ? "default" : "outline"}
          size="icon"
          aria-label="Walk the route"
          aria-pressed={mode === "walk"}
          onClick={() => onChange("walk")}
        >
          <Route />
        </Button>
      </HotkeyTooltip>
      {children}
    </ButtonGroup>
  );
}

interface ToggleProps {
  on: boolean;
  onToggle: () => void;
  scopeSuffix?: string;
  shortcut?: string;
  tooltipSide?: TooltipSide;
}

function ViewToggle({
  name,
  iconOn: IconOn,
  iconOff: IconOff,
  on,
  onToggle,
  scopeSuffix = "",
  shortcut,
  tooltipSide = "top",
}: ToggleProps & { name: string; iconOn: LucideIcon; iconOff: LucideIcon }) {
  return (
    <HotkeyTooltip
      label={`${name} ${on ? "on" : "off"}${scopeSuffix}`}
      shortcut={shortcut}
      side={tooltipSide}
    >
      <Button variant="outline" size="icon" aria-label={name} aria-pressed={on} onClick={onToggle}>
        {on ? <IconOn /> : <IconOff className="opacity-50" />}
      </Button>
    </HotkeyTooltip>
  );
}

export function LightToggle(props: ToggleProps) {
  return <ViewToggle name="Lighting" iconOn={Lightbulb} iconOff={LightbulbOff} {...props} />;
}

export function SecretsToggle(props: ToggleProps) {
  return <ViewToggle name="Secrets" iconOn={Eye} iconOff={EyeOff} {...props} />;
}

export function LabelsToggle(props: ToggleProps) {
  return <ViewToggle name="Labels and notes" iconOn={MapPin} iconOff={MapPinOff} {...props} />;
}
