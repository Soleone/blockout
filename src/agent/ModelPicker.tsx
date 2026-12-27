import type { AgentEngine, AgentSettings } from "@soleone/agent-host/client";
import { AgentModelFields } from "@/components/soleone/agent";

/** Leaves the choice to the agent's own settings. */
const DEFAULT = "default";
const AUTO = "auto";

/** Both agents' models in one list, by "agent/model". */
export function ModelPicker({
  engines,
  settings,
  onChange,
}: {
  engines: AgentEngine[];
  settings: AgentSettings;
  onChange: (settings: AgentSettings) => void;
}) {
  const models = engines.flatMap(({ agent, label, models, error }) =>
    [
      {
        id: DEFAULT,
        label: error ? `${label} (not available)` : `${label} default`,
        efforts: [] as string[],
      },
      ...models,
    ].map((model) => ({
      id: `${agent}/${model.id}`,
      label: model.label,
      thinkingLevels: [AUTO, ...model.efforts],
      thinking: AUTO,
      disabled: Boolean(error),
    })),
  );
  return (
    <>
      <AgentModelFields
        models={models}
        model={`${settings.agent}/${settings.model ?? DEFAULT}`}
        thinking={settings.effort ?? AUTO}
        disabled={!engines.length}
        onChange={(id, effort) => {
          const slash = id.indexOf("/");
          const model = id.slice(slash + 1);
          onChange({
            agent: id.slice(0, slash),
            model: model === DEFAULT ? undefined : model,
            effort: effort === AUTO ? undefined : effort,
          });
        }}
      />
      <p className="text-xs text-muted-foreground">
        {engines.length
          ? "Applies from the next message. Switching between Claude and Pi starts a new chat."
          : "Asking Claude and Pi which models they have…"}
      </p>
    </>
  );
}
