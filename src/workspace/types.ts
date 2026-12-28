import type { Palette } from "../story/palette.ts";

interface PlayerMetrics {
  eyeHeight?: number;
  maxStep?: number;
  maxJump?: number;
  walkSpeed?: number;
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
  palette?: Palette;
  /** Storyboard ids in storyboards/<id>.json belonging to this game. */
  stories: string[];
  levels: LevelGroup[];
}

export interface GamesFile {
  palette?: Palette;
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
    };
