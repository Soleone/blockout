import { useEffect, useState } from "react";
import { useMultiplayer } from "@/multiplayer/session.tsx";
import { loadWorld } from "./api.ts";
import type { OpenWorld } from "./types.ts";

/** A game's world, reloaded when it changes here, through the agent or in the shared room. */
export function useWorld(gameId: string, changes: number) {
  const [open, setOpen] = useState<OpenWorld>();
  const [failure, setFailure] = useState<string>();
  const { mode, fetchRemoteResource, syncVersion } = useMultiplayer();
  const isGuest = mode === "guest";

  useEffect(() => {
    let current = true;
    const request = isGuest ? fetchRemoteResource<OpenWorld>("world", gameId) : loadWorld(gameId);
    request.then(
      (loaded) => {
        if (!current) return;
        setOpen(loaded);
        setFailure(undefined);
      },
      (error: Error) => current && setFailure(error.message),
    );
    return () => {
      current = false;
    };
  }, [gameId, changes, fetchRemoteResource, isGuest, syncVersion]);

  return { open, setOpen, failure, setFailure };
}
