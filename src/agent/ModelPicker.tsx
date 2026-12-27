import type { AgentEngine, AgentSettings } from "@soleone/agent-host/client";
import { useId } from "react";
import { AgentModelFields } from "@/components/soleone/agent";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Leaves the choice to the agent's own settings. */
const DEFAULT = "default";
const AUTO = "auto";

/** Provider first, then that provider's models and thinking level. */
export function ModelPicker({
  engines,
  settings,
  onChange,
}: {
  engines: AgentEngine[];
  settings: AgentSettings;
  onChange: (settings: AgentSettings) => void;
}) {
  const providerId = useId();
  const active = engines.find((each) => each.agent === settings.agent);
  const providers = engines.map(({ agent, label, error }) => ({
    value: agent,
    label: error ? `${label} (not available)` : label,
    disabled: Boolean(error),
  }));
  const models = [
    { id: DEFAULT, label: "Default", thinkingLevels: [AUTO], thinking: AUTO },
    ...(active?.models ?? []).map(({ id, label, efforts }) => ({
      id,
      label,
      thinkingLevels: [AUTO, ...efforts],
      thinking: AUTO,
    })),
  ];

  return (
    <div className="flex flex-col gap-3">
      <Field data-disabled={!engines.length}>
        <FieldLabel htmlFor={providerId}>Provider</FieldLabel>
        <Select
          value={settings.agent}
          onValueChange={(next) =>
            next !== null &&
            next !== settings.agent &&
            onChange({ agent: next, model: undefined, effort: undefined })
          }
          disabled={!engines.length}
          items={providers}
        >
          <SelectTrigger id={providerId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {providers.map((option) => (
                <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      <AgentModelFields
        models={models}
        model={settings.model ?? DEFAULT}
        thinking={settings.effort ?? AUTO}
        disabled={!engines.length || Boolean(active?.error)}
        onChange={(model, effort) => {
          onChange({
            agent: settings.agent,
            model: model === DEFAULT ? undefined : model,
            effort: effort === AUTO ? undefined : effort,
          });
        }}
      />
      <p className="text-xs text-muted-foreground">
        {!engines.length
          ? "Asking providers which models they have…"
          : active?.error
            ? active.error
            : "Applies from the next message. Switching providers starts a new chat."}
      </p>
    </div>
  );
}
