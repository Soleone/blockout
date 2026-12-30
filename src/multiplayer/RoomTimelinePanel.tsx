import {
  ArrowUp,
  Brain,
  Check,
  CornerDownLeft,
  LoaderCircle,
  MapPin,
  Sparkles,
  Square,
  Undo2,
  Wrench,
  X,
} from "lucide-react";
import { type Dispatch, memo, type ReactNode, type SetStateAction, useId, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { PanelMessage } from "@/agent/messages.ts";
import type { AgentTool } from "@/components/soleone/agent";
import { QuestionCard, questionOf } from "@/components/soleone/agent/agent-question";
import { askUser } from "@/components/soleone/agent/ask-user";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/soleone/tooltip/tooltip";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Message, MessageContent, MessageHeader } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "@/components/ui/message-scroller";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { agentMentionTriggers, parseAgentContext, parseRoomInput } from "./mention.ts";
import { type RoomFeedItem, useMultiplayer } from "./session.tsx";

type AgentTurn = { id: string; role: PanelMessage["role"]; messages: PanelMessage[] };

type AgentBlock =
  | { type: "text"; text: string }
  | { type: "steps"; tools: AgentTool[] }
  | { type: "question"; id: string; node: ReactNode };

type TimelineEntry =
  | { kind: "room"; item: RoomFeedItem }
  | { kind: "agent"; turn: AgentTurn; isLastTurn: boolean };

function turnsOf(messages: PanelMessage[]): AgentTurn[] {
  const turns: AgentTurn[] = [];
  for (const message of messages) {
    const last = turns.at(-1);
    if (message.role === "assistant" && last?.role === "assistant") last.messages.push(message);
    else turns.push({ id: message.id, role: message.role, messages: [message] });
  }
  return turns;
}

function blocksOf(
  messages: PanelMessage[],
  locked: boolean,
  onAnswer: (text: string) => void,
): AgentBlock[] {
  const blocks: AgentBlock[] = [];
  for (const message of messages) {
    if (message.text) blocks.push({ type: "text", text: message.text });
    for (const tool of message.tools ?? []) {
      const question =
        tool.name === askUser.name && tool.status === "complete"
          ? questionOf(tool.arguments)
          : undefined;
      if (question) {
        blocks.push({
          type: "question",
          id: tool.id,
          node: <QuestionCard question={question} locked={locked} onAnswer={onAnswer} />,
        });
        continue;
      }
      const last = blocks.at(-1);
      if (last?.type === "steps") last.tools.push(tool);
      else blocks.push({ type: "steps", tools: [tool] });
    }
  }
  return blocks;
}

/** Puts each agent turn before the first room item that came after it. Turns without a time are from before the room. */
function timelineOf(turns: AgentTurn[], feed: RoomFeedItem[]): TimelineEntry[] {
  const waiting = turns.map((turn, index): TimelineEntry & { kind: "agent" } => ({
    kind: "agent",
    turn,
    isLastTurn: index === turns.length - 1,
  }));
  const merged: TimelineEntry[] = [];
  for (const item of feed) {
    while (waiting[0] && (waiting[0].turn.messages[0].timestamp ?? 0) <= Date.parse(item.timestamp))
      merged.push(waiting.shift()!);
    // Once approved, the prompt shows as the message to the agent.
    if (item.kind !== "prompt_request" || item.status !== "approved")
      merged.push({ kind: "room", item });
  }
  return [...merged, ...waiting];
}

function formatShortTime(time: string | number): string {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function TurnTime({ turn }: { turn: AgentTurn }) {
  const { timestamp } = turn.messages[0];
  if (!timestamp) return null;
  return (
    <span className="ml-1.5 font-normal text-muted-foreground/75">
      {formatShortTime(timestamp)}
    </span>
  );
}

function ToolStep({ tool }: { tool: AgentTool }) {
  const line = (
    <TraceLine status={tool.status === "complete" ? undefined : tool.status}>
      <TraceIcon>
        <Wrench />
      </TraceIcon>
      <TraceTitle>{tool.label}</TraceTitle>
    </TraceLine>
  );
  if (!tool.input && !tool.output) return line;
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <div className="flex flex-col gap-2">
          {tool.input ? (
            <pre className="max-h-48 overflow-auto rounded-md bg-muted px-2 py-1.5 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-foreground">
              {tool.input}
            </pre>
          ) : null}
          {tool.output ? (
            <pre className="max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap wrap-anywhere">
              {tool.output}
            </pre>
          ) : null}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

const AssistantText = memo(function AssistantText({ text }: { text: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 text-sm leading-relaxed wrap-break-word">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        allowedElements={[
          "p",
          "strong",
          "em",
          "del",
          "a",
          "ul",
          "ol",
          "li",
          "code",
          "pre",
          "br",
          "blockquote",
          "hr",
          "h1",
          "h2",
          "h3",
          "h4",
          "table",
          "thead",
          "tbody",
          "tr",
          "th",
          "td",
        ]}
        components={{
          a: ({ children, href }) =>
            href ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-4"
              >
                {children}
              </a>
            ) : (
              <>{children}</>
            ),
          h1: ({ children }) => <h3 className="mt-2 text-base font-semibold">{children}</h3>,
          h2: ({ children }) => <h3 className="mt-2 text-base font-semibold">{children}</h3>,
          h3: ({ children }) => <h4 className="mt-1 font-semibold">{children}</h4>,
          h4: ({ children }) => <h4 className="mt-1 font-semibold">{children}</h4>,
          ul: ({ children }) => <ul className="list-disc pl-5">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5">{children}</ol>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 pl-3 text-muted-foreground">{children}</blockquote>
          ),
          hr: () => <hr className="border-border" />,
          code: ({ children }) => (
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>
          ),
          pre: ({ children }) => (
            <pre className="overflow-auto rounded-md bg-muted p-2 whitespace-pre-wrap [&_code]:p-0">
              {children}
            </pre>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full border-collapse text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-muted/50">{children}</thead>,
          tr: ({ children }) => <tr className="border-b last:border-b-0">{children}</tr>,
          th: ({ children, style }) => (
            <th style={style} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children, style }) => (
            <td style={style} className="px-2 py-1.5 align-top">
              {children}
            </td>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});

export function RoomTimelinePanel(props: RoomTimelinePanelProps) {
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      <RoomTimelinePanelInner {...props} />
    </MessageScrollerProvider>
  );
}

interface RoomTimelinePanelProps {
  messages: PanelMessage[];
  prompt: string;
  onPromptChange: Dispatch<SetStateAction<string>>;
  busy: boolean;
  error?: string;
  placeholder: string;
  emptyTitle: string;
  emptyDescription: string;
  suggestions: string[];
  composerTarget: "room" | "agent";
  onToggleTarget: () => void;
  onPinView: () => void;
  onSend: (text: string) => void;
  onAnswerQuestion: (text: string) => void;
  onStop: () => void;
  model?: { name: string; thinking: string };
  modelPicker?: ReactNode;
}

function RoomTimelinePanelInner({
  messages,
  prompt,
  onPromptChange,
  busy,
  error,
  placeholder,
  emptyTitle,
  emptyDescription,
  suggestions,
  composerTarget,
  onToggleTarget,
  onPinView,
  onSend,
  onAnswerQuestion,
  onStop,
  model,
  modelPicker,
}: RoomTimelinePanelProps) {
  const mp = useMultiplayer();
  const { scrollToEnd } = useMessageScroller();
  const promptId = useId();
  const turns = useMemo(() => turnsOf(messages), [messages]);
  const triggers = agentMentionTriggers(mp.agentHandle);
  const selfName = mp.displayName.trim() || (mp.mode === "host" ? "Director" : "Guest");

  const timeline = useMemo(() => timelineOf(turns, mp.roomFeed), [turns, mp.roomFeed]);

  const toAgent =
    composerTarget === "agent" || parseRoomInput(prompt, mp.agentHandle).target === "agent";

  function submit() {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    onSend(trimmed);
    onPromptChange((current) => (current.trim() === trimmed ? "" : current));
    window.requestAnimationFrame(() => scrollToEnd({ behavior: "smooth" }));
  }

  return (
    <section
      aria-label="Shared room and agent timeline"
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-3"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-border bg-card/60 px-2.5 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          {mp.connecting ? (
            <LoaderCircle
              className="size-3 shrink-0 animate-spin text-muted-foreground"
              aria-hidden
            />
          ) : (
            <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden />
          )}
          <span className="font-medium">
            {mp.connecting ? "Connecting…" : `Room (${mp.peers.length})`}
          </span>
          <span className="truncate text-muted-foreground">· {triggers.join(" / ")}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="icon-xs"
            variant="ghost"
            title="Drop a clickable jump link to your current page"
            aria-label="Pin current view to chat"
            onClick={onPinView}
          >
            <MapPin className="size-3.5" />
          </Button>
          <Button
            size="xs"
            variant={composerTarget === "agent" ? "default" : "outline"}
            aria-pressed={composerTarget === "agent"}
            onClick={onToggleTarget}
            title="Send the next message to the agent instead of the room"
          >
            {composerTarget === "agent" ? (
              <>
                <Sparkles className="size-3" data-icon="inline-start" />@{mp.agentHandle}
              </>
            ) : (
              "Room chat"
            )}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <MessageScroller>
          <MessageScrollerViewport>
            <MessageScrollerContent>
              {timeline.length === 0 ? (
                <MessageScrollerItem messageId="empty">
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>{emptyTitle}</EmptyTitle>
                      <EmptyDescription>{emptyDescription}</EmptyDescription>
                    </EmptyHeader>
                    {suggestions.length > 0 ? (
                      <EmptyContent className="items-stretch">
                        {suggestions.map((suggestion) => (
                          <Button
                            key={suggestion}
                            variant="outline"
                            className="h-auto justify-start text-left whitespace-normal"
                            onClick={() => onPromptChange(`@${mp.agentHandle} ${suggestion}`)}
                          >
                            {suggestion}
                          </Button>
                        ))}
                      </EmptyContent>
                    ) : null}
                  </Empty>
                </MessageScrollerItem>
              ) : (
                timeline.map((entry) => {
                  if (entry.kind === "room") {
                    const item = entry.item;
                    if (item.kind === "chat") {
                      const isSelf = item.author === selfName;
                      const time = formatShortTime(item.timestamp);
                      return (
                        <MessageScrollerItem key={`room-${item.id}`} messageId={`room-${item.id}`}>
                          <Message align={isSelf ? "end" : "start"}>
                            <MessageContent>
                              <MessageHeader>
                                <span>{item.author}</span>
                                {time ? (
                                  <span className="ml-1.5 font-normal text-muted-foreground/75">
                                    {time}
                                  </span>
                                ) : null}
                              </MessageHeader>
                              <Bubble
                                variant={isSelf ? "tinted" : "muted"}
                                align={isSelf ? "end" : "start"}
                              >
                                <BubbleContent>{item.text}</BubbleContent>
                              </Bubble>
                              {item.pin ? (
                                <Button
                                  size="xs"
                                  variant="outline"
                                  onClick={() => mp.jumpToPin(item.pin!)}
                                >
                                  <MapPin className="size-3" data-icon="inline-start" />
                                  Jump to {item.pin.label}
                                </Button>
                              ) : null}
                            </MessageContent>
                          </Message>
                        </MessageScrollerItem>
                      );
                    }

                    if (item.kind === "activity") {
                      return (
                        <MessageScrollerItem key={`room-${item.id}`} messageId={`room-${item.id}`}>
                          <div className="flex items-center justify-between gap-2 px-1 text-2xs text-muted-foreground">
                            <span className="truncate">
                              <span className="font-medium text-foreground/80">{item.author}</span>{" "}
                              {item.summary}
                            </span>
                            {item.undoKind &&
                            item.targetId &&
                            (mp.mode === "host" || mp.myPermissions.canEdit) ? (
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => void mp.undoActivity(item.undoKind!, item.targetId!)}
                              >
                                <Undo2 className="size-3" data-icon="inline-start" />
                                Undo
                              </Button>
                            ) : null}
                          </div>
                        </MessageScrollerItem>
                      );
                    }

                    if (item.kind === "access_request") {
                      return (
                        <MessageScrollerItem key={`room-${item.id}`} messageId={`room-${item.id}`}>
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs">
                            <span className="min-w-0 truncate">
                              <span className="font-medium">{item.author}</span> wants{" "}
                              {item.requestKind === "edit"
                                ? "edit access"
                                : `@${mp.agentHandle} access`}
                            </span>
                            {mp.mode === "host" && !item.resolved ? (
                              <Button
                                size="xs"
                                onClick={() =>
                                  mp.setPeerPermission(
                                    item.peerId,
                                    item.requestKind === "edit"
                                      ? { canEdit: true }
                                      : { canPromptAgent: true },
                                  )
                                }
                              >
                                Allow
                              </Button>
                            ) : (
                              <Badge variant="secondary">
                                {item.resolved ? "Granted" : "Pending"}
                              </Badge>
                            )}
                          </div>
                        </MessageScrollerItem>
                      );
                    }

                    if (item.kind === "keep_request") {
                      const open =
                        !item.resolved && mp.sketches.some(({ area }) => area.id === item.sketchId);
                      return (
                        <MessageScrollerItem key={`room-${item.id}`} messageId={`room-${item.id}`}>
                          <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card px-2.5 py-2 text-xs">
                            <span>
                              <span className="font-medium">{item.author}</span> wants to keep “
                              {item.title}”
                            </span>
                            {open ? (
                              <div className="flex gap-1.5">
                                <Button
                                  size="xs"
                                  onClick={() => void mp.answerKeepRequest(item.id, true)}
                                >
                                  <Check className="size-3" data-icon="inline-start" />
                                  Keep
                                </Button>
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => void mp.answerKeepRequest(item.id, false)}
                                >
                                  <X className="size-3" data-icon="inline-start" />
                                  Dismiss
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        </MessageScrollerItem>
                      );
                    }

                    return (
                      <MessageScrollerItem key={`room-${item.id}`} messageId={`room-${item.id}`}>
                        <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card px-2.5 py-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">
                              {item.author} asked @{mp.agentHandle}
                            </span>
                            <Badge variant="outline">{item.status}</Badge>
                          </div>
                          <p className="text-foreground/90">{item.prompt}</p>
                          {mp.mode === "host" && item.status === "pending" ? (
                            <div className="flex gap-1.5">
                              <Button size="xs" onClick={() => mp.approvePromptRequest(item.id)}>
                                <Check className="size-3" data-icon="inline-start" />
                                Approve &amp; Send
                              </Button>
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => mp.dismissPromptRequest(item.id)}
                              >
                                <X className="size-3" data-icon="inline-start" />
                                Dismiss
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      </MessageScrollerItem>
                    );
                  }

                  const { turn, isLastTurn } = entry;
                  if (turn.role === "user") {
                    const rawText = turn.messages[0].text;
                    const parsed = parseAgentContext(rawText);
                    const author = parsed?.author;
                    const displayPrompt = parsed?.prompt ?? rawText;
                    const isSelf = !author || author === selfName;
                    return (
                      <MessageScrollerItem key={`agent-${turn.id}`} messageId={`agent-${turn.id}`}>
                        <Message align={isSelf ? "end" : "start"}>
                          <MessageContent>
                            <MessageHeader>
                              <span>{author ?? selfName}</span>
                              <span className="ml-1.5 font-normal text-muted-foreground">
                                → @{mp.agentHandle}
                              </span>
                              <TurnTime turn={turn} />
                            </MessageHeader>
                            {displayPrompt ? (
                              <Bubble
                                align={isSelf ? "end" : "start"}
                                variant={isSelf ? "tinted" : "muted"}
                              >
                                <BubbleContent>{displayPrompt}</BubbleContent>
                              </Bubble>
                            ) : null}
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    );
                  }

                  return (
                    <MessageScrollerItem key={`agent-${turn.id}`} messageId={`agent-${turn.id}`}>
                      <Message align="start">
                        <MessageContent>
                          <MessageHeader>
                            <span className="inline-flex items-center gap-1">
                              <Sparkles className="size-3 text-primary" aria-hidden />@
                              {mp.agentHandle}
                            </span>
                            <TurnTime turn={turn} />
                          </MessageHeader>
                          <div className="flex min-w-0 flex-col gap-3">
                            {blocksOf(turn.messages, !isLastTurn || busy, onAnswerQuestion).map(
                              (block, blockIndex) =>
                                block.type === "text" ? (
                                  <AssistantText key={blockIndex} text={block.text} />
                                ) : block.type === "steps" ? (
                                  <Trace key={block.tools[0].id}>
                                    {block.tools.map((tool) => (
                                      <ToolStep key={tool.id} tool={tool} />
                                    ))}
                                  </Trace>
                                ) : (
                                  <div key={block.id} className="min-w-0">
                                    {block.node}
                                  </div>
                                ),
                            )}
                          </div>
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                  );
                })
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>The agent could not continue</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <form
        className="shrink-0"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor={promptId} className="sr-only">
          Message the room or agent
        </label>
        <InputGroup>
          <InputGroupTextarea
            id={promptId}
            value={prompt}
            onChange={(event) => onPromptChange(event.target.value)}
            className="max-h-40"
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
            placeholder={placeholder}
            maxLength={4000}
            rows={2}
          />
          <InputGroupAddon align="block-end" className="justify-end">
            {busy && mp.mode === "host" ? (
              <InputGroupButton type="button" size="sm" variant="outline" onClick={onStop}>
                <Square data-icon="inline-start" />
                Stop
              </InputGroupButton>
            ) : (
              <InputGroupButton
                type="submit"
                size="sm"
                variant={prompt.trim() ? "default" : "secondary"}
                aria-disabled={!prompt.trim()}
              >
                {toAgent ? (
                  <Sparkles data-icon="inline-start" />
                ) : (
                  <ArrowUp data-icon="inline-start" />
                )}
                {toAgent ? `Ask @${mp.agentHandle}` : "Send to room"}
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>

      <div className="flex min-w-0 shrink-0 items-center gap-2 text-xs text-muted-foreground">
        <p role="status" className="flex shrink-0 items-center gap-1.5">
          {busy ? (
            <>
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
              Working
            </>
          ) : (
            <>
              <Kbd aria-label="Enter">
                <CornerDownLeft />
              </Kbd>
              send
              <Kbd aria-label="Shift Enter" className="ml-1">
                ⇧<CornerDownLeft />
              </Kbd>
              line
            </>
          )}
        </p>
        <div className="ml-auto flex min-w-0 items-center gap-1.5">
          {modelPicker ? (
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    variant="secondary"
                    size="xs"
                    className="min-w-0"
                    aria-label="Change model"
                  />
                }
              >
                <Brain data-icon="inline-start" />
                <span className="truncate">
                  {model ? `${model.name} · ${model.thinking}` : "Model"}
                </span>
              </PopoverTrigger>
              <PopoverContent side="top" align="end" className="w-80">
                {modelPicker}
              </PopoverContent>
            </Popover>
          ) : model ? (
            <Tooltip>
              <TooltipTrigger render={<Badge variant="secondary" className="min-w-0" />}>
                <Brain />
                <span className="truncate">
                  {model.name} · {model.thinking}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                Model {model.name}, thinking {model.thinking}
              </TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      </div>
    </section>
  );
}
