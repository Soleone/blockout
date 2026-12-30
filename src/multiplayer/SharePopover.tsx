import { Check, Copy, Eye, Link2, LogOut, MapPin, Pencil, Sparkles, Users, X } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { formatInvite, isLocalInvite } from "./protocol.ts";
import { useMultiplayer } from "./session.tsx";

/** An icon that fills with the accent color while it is on. */
function PeerToggle({
  on,
  label,
  onToggle,
  children,
}: {
  on: boolean;
  label: string;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      size="icon-xs"
      variant={on ? "default" : "outline"}
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onToggle}
    >
      {children}
    </Button>
  );
}

export function SharePopover() {
  const mp = useMultiplayer();
  const [joinInput, setJoinInput] = useState("");
  const [copied, setCopied] = useState(false);

  const pendingAccess =
    mp.mode === "host"
      ? mp.roomFeed.filter(
          (i): i is Extract<typeof i, { kind: "access_request" }> =>
            i.kind === "access_request" && !i.resolved,
        )
      : [];
  const pendingPrompts =
    mp.mode === "host"
      ? mp.roomFeed.filter(
          (i): i is Extract<typeof i, { kind: "prompt_request" }> =>
            i.kind === "prompt_request" && i.status === "pending",
        )
      : [];
  const pendingKeeps = mp.roomFeed.filter(
    (i) =>
      i.kind === "keep_request" &&
      !i.resolved &&
      mp.sketches.some(({ area }) => area.id === i.sketchId),
  );
  const pendingCount = pendingAccess.length + pendingPrompts.length + pendingKeeps.length;
  const firstPending = pendingAccess[0];

  async function copyInvite() {
    if (!mp.inviteUrl) return;
    try {
      await navigator.clipboard.writeText(formatInvite(mp.inviteUrl));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts.
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      {firstPending ? (
        <div className="flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-xs shadow-xs">
          <span className="max-w-44 truncate">
            <span className="font-medium">{firstPending.author}</span> wants{" "}
            {firstPending.requestKind === "edit" ? "edit" : `@${mp.agentHandle}`}
          </span>
          <Button
            size="xs"
            onClick={() =>
              mp.setPeerPermission(
                firstPending.peerId,
                firstPending.requestKind === "edit" ? { canEdit: true } : { canPromptAgent: true },
              )
            }
          >
            Allow
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Dismiss request"
            onClick={() => mp.dismissAccessRequest(firstPending.id)}
          >
            <X className="size-3" />
          </Button>
        </div>
      ) : null}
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
                    : mp.connecting
                      ? "Connecting…"
                      : `Live (${mp.peers.length})`}
              </span>
              {pendingCount > 0 ? <Badge>{pendingCount}</Badge> : null}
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
                  <Label htmlFor="mp-join">Join a room</Label>
                  <div className="flex gap-1.5">
                    <Input
                      id="mp-join"
                      value={joinInput}
                      onChange={(e) => setJoinInput(e.target.value)}
                      placeholder="Paste a room code or link"
                    />
                    <Button size="sm" variant="outline" type="submit" disabled={mp.connecting}>
                      <Link2 className="size-3.5" />
                    </Button>
                  </div>
                </form>
              </>
            ) : (
              <>
                {mp.inviteUrl && isLocalInvite(mp.inviteUrl) ? (
                  <div className="flex flex-col gap-1.5">
                    <Button size="sm" className="w-full" onClick={() => void copyInvite()}>
                      {copied ? (
                        <Check className="size-3.5" data-icon="inline-start" />
                      ) : (
                        <Copy className="size-3.5" data-icon="inline-start" />
                      )}
                      {copied ? "Copied" : "Copy room code"}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      Others paste it in their Blockout under Share.
                    </p>
                  </div>
                ) : mp.inviteUrl ? (
                  <div className="flex items-center gap-1.5">
                    <Input readOnly value={mp.inviteUrl} />
                    <Button size="icon-sm" variant="outline" onClick={() => void copyInvite()}>
                      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    </Button>
                  </div>
                ) : null}

                {mp.mode === "host" ? (
                  <>
                    {pendingAccess.length > 0 ? (
                      <div className="flex flex-col gap-1.5">
                        {pendingAccess.map((req) => (
                          <div
                            key={req.id}
                            className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-2 py-1.5 text-xs"
                          >
                            <span className="truncate">
                              <span className="font-medium">{req.author}</span> wants{" "}
                              {req.requestKind === "edit" ? "edit access" : `@${mp.agentHandle}`}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                size="xs"
                                onClick={() =>
                                  mp.setPeerPermission(
                                    req.peerId,
                                    req.requestKind === "edit"
                                      ? { canEdit: true }
                                      : { canPromptAgent: true },
                                  )
                                }
                              >
                                Allow
                              </Button>
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                aria-label="Dismiss request"
                                onClick={() => mp.dismissAccessRequest(req.id)}
                              >
                                <X className="size-3" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <label className="flex items-center gap-2 text-xs">
                      <Checkbox
                        checked={mp.fullAccess}
                        onCheckedChange={(checked) => mp.setFullAccess(Boolean(checked))}
                      />
                      Full access for everyone: edit, and use the agent on your account
                    </label>
                  </>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary">
                      {mp.myPermissions.canEdit ? "Can edit" : "Review only"}
                    </Badge>
                    {!mp.myPermissions.canEdit ? (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={mp.pendingMyRequests.edit}
                        onClick={() => mp.requestAccess("edit")}
                      >
                        {mp.pendingMyRequests.edit ? "Edit requested…" : "Request edit"}
                      </Button>
                    ) : null}
                    {!mp.myPermissions.canPromptAgent ? (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={mp.pendingMyRequests.agent}
                        onClick={() => mp.requestAccess("agent")}
                      >
                        {mp.pendingMyRequests.agent
                          ? `@${mp.agentHandle} requested…`
                          : `Request @${mp.agentHandle}`}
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
                      const { canEdit, canPromptAgent } = peer.permissions;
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
                              <PeerToggle
                                on={following}
                                label={following ? "Stop following" : `Follow ${peer.name}`}
                                onToggle={() =>
                                  mp.setFollowingPeerId(following ? null : peer.peerId)
                                }
                              >
                                <Eye className="size-3" />
                              </PeerToggle>
                            ) : null}
                            {mp.mode === "host" && peer.role === "guest" ? (
                              <>
                                <PeerToggle
                                  on={canEdit}
                                  label={canEdit ? "Can edit. Click to revoke" : "Allow editing"}
                                  onToggle={() =>
                                    mp.setPeerPermission(peer.peerId, { canEdit: !canEdit })
                                  }
                                >
                                  <Pencil className="size-3" />
                                </PeerToggle>
                                <PeerToggle
                                  on={canPromptAgent}
                                  label={
                                    canPromptAgent
                                      ? "Can use the agent. Click to revoke"
                                      : "Allow using the agent without approval"
                                  }
                                  onToggle={() =>
                                    mp.setPeerPermission(peer.peerId, {
                                      canPromptAgent: !canPromptAgent,
                                    })
                                  }
                                >
                                  <Sparkles className="size-3" />
                                </PeerToggle>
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
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={mp.rejoinHostRoute}
                  >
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
    </div>
  );
}
