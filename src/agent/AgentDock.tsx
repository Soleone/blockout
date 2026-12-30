import { type AgentEngine, agentClient, emptyAgent } from "@soleone/agent-host/client";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { panelMessages } from "@/agent/messages.ts";
import { ModelPicker } from "@/agent/ModelPicker.tsx";
import { AgentPanel } from "@/components/soleone/agent";
import { AgentSessionSwitcher } from "@/components/soleone/agent/agent-sessions";
import { AgentSidebar } from "@/components/soleone/agent/agent-sidebar";
import { RoomTimelinePanel } from "@/multiplayer/RoomTimelinePanel.tsx";
import { useMultiplayer } from "@/multiplayer/session.tsx";
import type { StoryEvent, View } from "@/story/types.ts";
import type { AppRoute } from "@/workspace/types.ts";

import { DraftPrompt } from "./draftPrompt.ts";

const agent = agentClient("/api/agent/");

const suggestions: Record<View["page"], string[]> = {
  story: [
    "Draft three different versions of what comes next",
    "Sketch the open moment in 3D",
    "What is weak in the draft I have open?",
    "Work out the moment I have open, step by step",
    "Let me tell you an idea. Ask me what you need to know",
  ],
  world: [
    "Lay out the places of my storyboard as a world",
    "Where could a shortcut fold this world back on itself?",
    "Which places feel like a corridor, and what would fix it?",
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
  route,
  onEvent,
  children,
}: {
  page: View["page"];
  route: AppRoute;
  onEvent: (event: StoryEvent) => void;
  children: ReactNode;
}) {
  const mp = useMultiplayer();
  const {
    mode: mpMode,
    publishAgentState,
    registerHostAgentPrompter,
    remoteAgentState,
    agentHandle,
    sendRoomInput,
  } = mp;
  const [localState, setLocalState] = useState(emptyAgent);
  const [engines, setEngines] = useState<AgentEngine[]>([]);
  const [prompt, setPrompt] = useState("");
  const [failure, setFailure] = useState<string>();
  const [composerTarget, setComposerTarget] = useState<"room" | "agent">("room");

  const heard = useEffectEvent((event: StoryEvent) => {
    onEvent(event);
    publishAgentState(localState, event);
  });
  useEffect(() => {
    if (mpMode === "guest") return;
    return agent.watch(
      (next) => {
        setLocalState(next);
        publishAgentState(next);
      },
      (event: StoryEvent) => heard(event),
    );
  }, [mpMode, publishAgentState]);

  useEffect(() => {
    if (mpMode === "guest") return;
    // Without the list, the picker still shows what is in use.
    agent.models().then(setEngines, () => {});
  }, [mpMode]);

  const sendToHostAgent = useEffectEvent((text: string) => run(agent.prompt(text, [])));
  useEffect(() => {
    if (mpMode === "host") {
      registerHostAgentPrompter(sendToHostAgent);
      return () => registerHostAgentPrompter(null);
    }
    return undefined;
  }, [mpMode, registerHostAgentPrompter]);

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

  const state =
    mpMode === "guest"
      ? ((remoteAgentState as typeof emptyAgent | null) ?? emptyAgent)
      : localState;
  const { settings, busy } = state;
  const label = (name: string) => engines.find((each) => each.agent === name)?.label ?? name;
  const isMultiplayer = mpMode !== "solo";
  const placeholder = isMultiplayer
    ? composerTarget === "agent"
      ? `Prompt @${agentHandle}…`
      : `Message room, or @${agentHandle} / @a to ask the agent…`
    : "Tell it what you have in mind…";

  const modelInfo = state.model ?? {
    name: `${label(settings.agent)} ${settings.model ?? ""}`.trim(),
    thinking: settings.effort ?? "auto",
  };
  const modelPicker =
    mp.mode === "guest" ? undefined : (
      <ModelPicker
        engines={engines}
        settings={settings}
        onChange={(next) => void run(agent.configure(next))}
      />
    );
  const emptyTitle = {
    story: "Talk about the story",
    world: "Lay out the world",
    levels: "Explore a level",
  }[page];
  const emptyDescription =
    "Ask for storyboards or a 3D sketch. Level previews stay temporary until you keep them.";

  return (
    <AgentSidebar
      busy={busy}
      header={
        mpMode === "guest" ? (
          <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
            Shared room · @{agentHandle}
          </div>
        ) : (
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
        )
      }
      agent={
        isMultiplayer ? (
          <RoomTimelinePanel
            sessionId={state.current ?? "default"}
            messages={panelMessages(state.messages, busy)}
            prompt={prompt}
            onPromptChange={setPrompt}
            busy={busy}
            error={failure ?? state.error}
            placeholder={placeholder}
            emptyTitle={emptyTitle}
            emptyDescription={emptyDescription}
            suggestions={suggestions[page]}
            composerTarget={composerTarget}
            onToggleTarget={() => setComposerTarget((prev) => (prev === "room" ? "agent" : "room"))}
            onPinView={() =>
              mp.sendRoomInput("Look here", {
                pin: {
                  label:
                    route.section === "world"
                      ? "World"
                      : route.section === "levels"
                        ? (route.levelId ?? "Levels")
                        : (route.storyId ?? "Storyboards"),
                  route,
                },
              })
            }
            onSend={(text) => sendRoomInput(text, { forceAgent: composerTarget === "agent" })}
            onAnswerQuestion={(text) => sendRoomInput(text, { forceAgent: true })}
            onStop={() => {
              if (mpMode !== "guest") void run(agent.abort());
            }}
            model={modelInfo}
            modelPicker={modelPicker}
          />
        ) : (
          <AgentPanel
            messages={panelMessages(state.messages, busy)}
            prompt={prompt}
            onPromptChange={setPrompt}
            busy={busy}
            model={modelInfo}
            modelPicker={modelPicker}
            error={failure ?? state.error}
            placeholder={placeholder}
            emptyTitle={emptyTitle}
            emptyDescription={emptyDescription}
            suggestions={suggestions[page]}
            onSend={(text, images) => run(agent.prompt(text, images))}
            onStop={() => void run(agent.abort())}
            acceptImages
          />
        )
      }
    >
      <DraftPrompt.Provider
        value={(text) => {
          setComposerTarget("agent");
          setPrompt((existing) => (existing ? existing + "\n\n" + text : text));
        }}
      >
        {children}
      </DraftPrompt.Provider>
    </AgentSidebar>
  );
}
