import { useState } from "react";
import { Check, ChevronDown, ChevronRight, MapPin, Sparkles, Undo2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Message, MessageContent, MessageHeader } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { agentMentionTriggers } from "./mention.ts";
import { useMultiplayer } from "./session.tsx";

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function RoomOverlay({
  composerTarget,
  onToggleTarget,
  onPinView,
}: {
  composerTarget: "room" | "agent";
  onToggleTarget: () => void;
  onPinView: () => void;
}) {
  const mp = useMultiplayer();
  const [collapsed, setCollapsed] = useState(false);

  if (mp.mode === "solo") return null;

  const triggers = agentMentionTriggers(mp.agentHandle);
  const selfName = mp.displayName.trim() || (mp.mode === "host" ? "Director" : "Guest");

  return (
    <div className="flex shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card/60">
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
        <button
          type="button"
          className="flex min-w-0 items-center gap-1.5 text-left"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
        >
          {collapsed ? (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden />
          <span className="font-medium">Room ({mp.peers.length})</span>
          <span className="truncate text-muted-foreground">· {triggers.join(" / ")}</span>
        </button>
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
            variant={composerTarget === "agent" ? "secondary" : "outline"}
            onClick={onToggleTarget}
            title="Switch whether plain messages go to room chat or directly to the agent"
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

      {!collapsed && mp.roomFeed.length > 0 ? (
        <div className="h-52 min-h-0 border-t border-border/70 bg-background/40 px-3 py-2">
          <MessageScrollerProvider>
            <MessageScroller>
              <MessageScrollerViewport>
                <MessageScrollerContent>
                  {mp.roomFeed.map((item) => {
                    if (item.kind === "chat") {
                      const isSelf = item.author === selfName;
                      const time = formatShortTime(item.timestamp);
                      return (
                        <MessageScrollerItem key={item.id}>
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
                        <MessageScrollerItem key={item.id}>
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
                        <MessageScrollerItem key={item.id}>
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

                    return (
                      <MessageScrollerItem key={item.id}>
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
                  })}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
        </div>
      ) : null}
    </div>
  );
}
