import { Check, MapPin, Sparkles, Undo2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { agentMentionTriggers } from "./mention.ts";
import { useMultiplayer } from "./session.tsx";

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
  if (mp.mode === "solo") return null;

  const triggers = agentMentionTriggers(mp.agentHandle);

  return (
    <div className="flex flex-col border-b border-border bg-muted/30">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-primary" aria-hidden />
          <span className="font-medium">Room ({mp.peers.length})</span>
          <span className="text-muted-foreground">· {triggers.join(" / ")}</span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="xs"
            variant="ghost"
            title="Drop a clickable jump link to your current page"
            onClick={onPinView}
          >
            <MapPin className="size-3" />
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

      {mp.roomFeed.length > 0 ? (
        <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto border-t border-border/60 px-3 py-2 text-xs">
          {mp.roomFeed.map((item) => {
            if (item.kind === "chat") {
              return (
                <div key={item.id} className="flex flex-col items-start gap-1">
                  <div>
                    <span className="font-medium">{item.author}: </span>
                    <span className="text-foreground/90">{item.text}</span>
                  </div>
                  {item.pin ? (
                    <Button size="xs" variant="outline" onClick={() => mp.jumpToPin(item.pin!)}>
                      <MapPin className="size-3" data-icon="inline-start" />
                      Jump to {item.pin.label}
                    </Button>
                  ) : null}
                </div>
              );
            }

            if (item.kind === "activity") {
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 text-2xs text-muted-foreground"
                >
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
              );
            }

            if (item.kind === "access_request") {
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded border bg-background px-2 py-1"
                >
                  <span>
                    <span className="font-medium">{item.author}</span> wants{" "}
                    {item.requestKind === "edit" ? "edit access" : `@${mp.agentHandle} access`}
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
                    <Badge variant="secondary">{item.resolved ? "Granted" : "Pending"}</Badge>
                  )}
                </div>
              );
            }

            return (
              <div
                key={item.id}
                className="flex flex-col gap-1.5 rounded border bg-background px-2 py-1.5"
              >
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
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
