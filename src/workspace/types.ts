import type { PlayerSpec } from "../area/types.ts";
import type { Palette } from "../story/palette.ts";

type PlayerMetrics = Partial<PlayerSpec> & { maxJump?: number };

/** Older game files called horizontal jump distance maxJump. */
export function gamePlayer(metrics?: PlayerMetrics): Partial<PlayerSpec> {
  const { maxJump, ...player } = metrics ?? {};
  if (maxJump !== undefined && player.maxJumpDist === undefined) player.maxJumpDist = maxJump;
  return player;
}

export interface LevelVariant {
  /** Matches areas/<id>.json. */
  id: string;
  label: string;
}

export interface LevelGroup {
  id: string;
  title: string;
  brief?: string;
  /** Optional storyboard id this level is connected to. */
  storyId?: string;
  variants: LevelVariant[];
  /** The variant id chosen by the director, if any. */
  picked?: string;
}

export interface Game {
  id: string;
  name: string;
  description?: string;
  unrealProject?: string;
  player?: PlayerMetrics;
  playerSource?: string;
  palette?: Palette;
  /** Storyboard ids in storyboards/<id>.json belonging to this game. */
  stories: string[];
  levels: LevelGroup[];
}

export interface GamesFile {
  palette?: Palette;
  agentHandle?: string;
  lastUnrealProjectPath?: string;
  games: Game[];
}

export type AppRoute =
  | {
      game: string;
      section: "stories";
      storyId?: string;
      variantId?: string;
      compare?: boolean;
      momentId?: string;
    }
  | {
      game: string;
      section: "levels";
      levelId?: string;
      variantId?: string;
      compare?: boolean;
      noteId?: string;
    }
  | { game: string; section: "world" };
