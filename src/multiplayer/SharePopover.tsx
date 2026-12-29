import { Check, Copy, Eye, Link2, LogOut, MapPin, Pencil, Sparkles, Users } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { useMultiplayer } from "./session.tsx";

export function SharePopover() {
  const mp = useMultiplayer();
  const [joinInput, setJoinInput] = useState("");
  const [copied, setCopied] = useState(false);

  async function copyInvite() {
    if (!mp.inviteUrl) return;
    try {
      await navigator.clipboard.writeText(mp.inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts.
    }
  }

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant={mp.mode === "solo" ? "ghost" : "secondary"}
            size="sm"
            aria-label="Multiplayer room"
          >
            {mp.mode !== "solo" ? (
              <span className="size-2 rounded-full bg-primary" aria-hidden />
            ) : (
              <Users className="size-4" />
            )}
            <span className="hidden sm:inline">
              {mp.mode === "solo"
                ? "Share"
                : mp.mode === "host"
                  ? `Room (${mp.peers.length})`
                  : `Live (${mp.peers.length})`}
            </span>
          </Button>
        }
      />
      <PopoverContent align="end" className="w-80">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mp-alias">Your name</Label>
            <Input
              id="mp-alias"
              name="mp-alias"
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              spellCheck={false}
              value={mp.displayName}
              onChange={(e) => mp.setDisplayName(e.target.value)}
              placeholder="Director"
            />
          </div>

          {mp.mode === "solo" ? (
            <>
              <Button
                size="sm"
                className="w-full"
                disabled={mp.connecting}
                onClick={() => void mp.startHosting()}
              >
                <Users className="size-3.5" data-icon="inline-start" />
                {mp.connecting ? "Starting room…" : "Start live room"}
              </Button>

              <Separator />

              <form
                className="flex flex-col gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (joinInput.trim()) void mp.joinRoomByUrl(joinInput.trim());
                }}
              >
                <Label htmlFor="mp-join">Join an invite link</Label>
                <div className="flex gap-1.5">
                  <Input
                    id="mp-join"
                    value={joinInput}
                    onChange={(e) => setJoinInput(e.target.value)}
                    placeholder="Paste #room=... link"
                  />
                  <Button size="sm" variant="outline" type="submit" disabled={mp.connecting}>
                    <Link2 className="size-3.5" />
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <>
              {mp.inviteUrl ? (
                <div className="flex items-center gap-1.5">
                  <Input readOnly value={mp.inviteUrl} />
                  <Button size="icon-sm" variant="outline" onClick={() => void copyInvite()}>
                    {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  </Button>
                </div>
              ) : null}

              {mp.mode === "host" ? (
                <label className="flex items-center gap-2 text-xs">
                  <Checkbox
                    checked={mp.allowAllEdit}
                    onCheckedChange={(checked) => mp.setAllowAllEdit(Boolean(checked))}
                  />
                  Let everyone edit pieces and storyboards
                </label>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary">
                    {mp.myPermissions.canEdit ? "Can edit" : "Review only"}
                  </Badge>
                  {!mp.myPermissions.canEdit ? (
                    <Button size="xs" variant="outline" onClick={() => mp.requestAccess("edit")}>
                      Request edit
                    </Button>
                  ) : null}
                  {!mp.myPermissions.canPromptAgent ? (
                    <Button size="xs" variant="outline" onClick={() => mp.requestAccess("agent")}>
                      Request @{mp.agentHandle}
                    </Button>
                  ) : (
                    <Badge variant="secondary">Can prompt @{mp.agentHandle}</Badge>
                  )}
                </div>
              )}

              <Separator />

              <div className="flex flex-col gap-1.5">
                <div className="text-xs font-medium text-muted-foreground">
                  In this room ({mp.peers.length})
                </div>
                <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
                  {mp.peers.map((peer) => {
                    const following = mp.followingPeerId === peer.peerId;
                    const isRemote = Boolean(mp.presences[peer.peerId]);
                    return (
                      <div
                        key={peer.peerId}
                        className="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="size-2 shrink-0 rounded-full bg-(--peer-color)"
                            // oxlint-disable-next-line shadcn/no-inline-styles -- sets only a CSS custom property for peer avatar color.
                            style={{ "--peer-color": peer.color } as CSSProperties}
                          />
                          <span className="truncate font-medium">{peer.name}</span>
                          {peer.role === "host" ? <Badge variant="outline">Host</Badge> : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {isRemote ? (
                            <Button
                              size="icon-xs"
                              variant={following ? "secondary" : "ghost"}
                              title={following ? "Stop following" : `Follow ${peer.name}`}
                              onClick={() => mp.setFollowingPeerId(following ? null : peer.peerId)}
                            >
                              <Eye className="size-3" />
                            </Button>
                          ) : null}
                          {mp.mode === "host" && peer.role === "guest" ? (
                            <>
                              <Button
                                size="icon-xs"
                                variant={peer.permissions.canEdit ? "secondary" : "ghost"}
                                title={
                                  peer.permissions.canEdit ? "Revoke edit access" : "Allow editing"
                                }
                                onClick={() =>
                                  mp.setPeerPermission(peer.peerId, {
                                    canEdit: !peer.permissions.canEdit,
                                  })
                                }
                              >
                                <Pencil className="size-3" />
                              </Button>
                              <Button
                                size="icon-xs"
                                variant={peer.permissions.canPromptAgent ? "secondary" : "ghost"}
                                title={
                                  peer.permissions.canPromptAgent
                                    ? "Revoke agent prompting"
                                    : "Allow direct agent prompting"
                                }
                                onClick={() =>
                                  mp.setPeerPermission(peer.peerId, {
                                    canPromptAgent: !peer.permissions.canPromptAgent,
                                  })
                                }
                              >
                                <Sparkles className="size-3" />
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {mp.mode === "host" || mp.myPermissions.canEdit ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={mp.bringEveryoneHere}
                >
                  <MapPin className="size-3.5" data-icon="inline-start" />
                  Bring everyone here
                </Button>
              ) : null}

              {mp.mode === "guest" && !mp.followingHostRoute && !mp.followingPeerId ? (
                <Button size="sm" variant="outline" className="w-full" onClick={mp.rejoinHostRoute}>
                  <Eye className="size-3.5" data-icon="inline-start" />
                  Follow host&apos;s page
                </Button>
              ) : null}

              <Button size="sm" variant="outline" className="w-full" onClick={mp.leaveSession}>
                <LogOut className="size-3.5" data-icon="inline-start" />
                {mp.mode === "host" ? "End room" : "Leave room"}
              </Button>
            </>
          )}

          {mp.error ? <p className="text-xs text-destructive">{mp.error}</p> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
