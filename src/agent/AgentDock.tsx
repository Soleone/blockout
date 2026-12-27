import { type AgentEngine, agentClient, emptyAgent } from "@soleone/agent-host/client";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { panelMessages } from "@/agent/messages.ts";
import { ModelPicker } from "@/agent/ModelPicker.tsx";
import { AgentPanel } from "@/components/soleone/agent";
import { AgentSessionSwitcher } from "@/components/soleone/agent/agent-sessions";
import { AgentSidebar } from "@/components/soleone/agent/agent-sidebar";
import type { StoryEvent, View } from "@/story/types.ts";

const agent = agentClient("/api/agent/");

const suggestions: Record<View["page"], string[]> = {
  story: [
    "Draft three different versions of what comes next",
    "Sketch the open moment in 3D",
    "What is weak in the draft I have open?",
    "Work out the moment I have open, step by step",
    "Let me tell you an idea. Ask me what you need to know",
  ],
  levels: [
    "Preview a revision that addresses my open spot notes",
    "Sketch a second route with a shortcut back to the start",
    "Which moment of the story does this level fit?",
    "Turn this level into a storyboard, with three drafts",
  ],
};

/** The app with an agent docked beside it that talks about the story and changes the storyboards. */
export function AgentDock({
  page,
  onEvent,
  children,
}: {
  page: View["page"];
  onEvent: (event: StoryEvent) => void;
  children: ReactNode;
}) {
  const [state, setState] = useState(emptyAgent);
  const [engines, setEngines] = useState<AgentEngine[]>([]);
  const [prompt, setPrompt] = useState("");
  const [failure, setFailure] = useState<string>();

  const heard = useEffectEvent(onEvent);
  useEffect(() => agent.watch(setState, (event: StoryEvent) => heard(event)), []);
  useEffect(() => {
    // Without the list, the picker still shows what is in use.
    agent.models().then(setEngines, () => {});
  }, []);

  async function run(change: Promise<unknown>) {
    try {
      await change;
      setFailure(undefined);
      return true;
    } catch (error) {
      setFailure((error as Error).message);
      return false;
    }
  }

  const { settings, busy } = state;
  const label = (name: string) => engines.find((each) => each.agent === name)?.label ?? name;

  return (
    <AgentSidebar
      busy={busy}
      header={
        <AgentSessionSwitcher
          sessions={state.chats.map(({ id, title, lastActive, settings }) => ({
            id,
            title,
            lastActive,
            detail: label(settings.agent),
            busy: id === state.current && busy,
          }))}
          current={state.current ?? null}
          onSelect={(id) => void run(agent.open(id))}
          onNew={() => void run(agent.fresh())}
        />
      }
      agent={
        <AgentPanel
          messages={panelMessages(state.messages, busy)}
          prompt={prompt}
          onPromptChange={setPrompt}
          busy={busy}
          model={
            state.model ?? {
              name: `${label(settings.agent)} ${settings.model ?? ""}`.trim(),
              thinking: settings.effort ?? "auto",
            }
          }
          modelPicker={
            <ModelPicker
              engines={engines}
              settings={settings}
              onChange={(next) => void run(agent.configure(next))}
            />
          }
          error={failure ?? state.error}
          placeholder="Tell it what you have in mind…"
          emptyTitle={page === "levels" ? "Explore a level" : "Talk about the story"}
          emptyDescription="Ask for storyboards or a 3D sketch. Level previews stay temporary until you keep them."
          suggestions={suggestions[page]}
          onSend={(text, images) => run(agent.prompt(text, images))}
          onStop={() => void run(agent.abort())}
          acceptImages
        />
      }
    >
      {children}
    </AgentSidebar>
  );
}
