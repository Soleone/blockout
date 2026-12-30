import type { PaletteSlot } from "./palette.ts";

export interface BeatTag {
  id: string;
  label: string;
  color?: PaletteSlot;
}

export const WAY_KINDS = ["branch", "secret", "shortcut"] as const;

/** The side view all drafts are drawn in: x to the right, y down. */
export const MAP = { width: 100, height: 50 };

/** One thing the player does inside a beat, and what it teaches them. */
interface Step {
  text: string;
  teaches?: string;
}

export interface Moment {
  id: string;
  title: string;
  text: string;
  /** Optional pacing/beat tag id; unstyled beats render neutral. */
  mood?: string;
  /** A guess, for the pacing. */
  minutes: number;
  x: number;
  y: number;
  steps?: Step[];
  /** The id of a child storyboard exploring this beat in detail or across variants. */
  storyboard?: string;
  /** The id of the 3D level that builds this beat. */
  level?: string;
}

/** An open space in the rock. */
interface Space {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A way off the main path, between two beats. */
export interface Way {
  kind: (typeof WAY_KINDS)[number];
  label: string;
  from: string;
  to: string;
  via?: [number, number][];
}

export interface Draft {
  id: string;
  title: string;
  idea: string;
  strength?: string;
  risk?: string;
  spaces: Space[];
  /** In the order the player meets them. */
  moments: Moment[];
  ways: Way[];
}

export interface StoryParent {
  storyboardId: string;
  beatId: string;
}

export interface Storyboard {
  id: string;
  title: string;
  brief: string;
  /** Optional parent link when this storyboard zooms into a beat of another storyboard. */
  parent?: StoryParent;
  /** Optional custom beat tags and colors for this storyboard. */
  tags?: BeatTag[];
  /** What every draft has to respect. */
  fixed: string[];
  ideas: string[];
  questions: string[];
  /** The draft the person locked in. */
  picked?: string;
  drafts: Draft[];
}

export interface StorySummary {
  id: string;
  title: string;
  brief: string;
  picked?: string;
  pickedTitle?: string;
  draftCount: number;
  parent?: StoryParent;
}

/** What the person has open, so the agent knows what "this" is. */
export interface View {
  page: "story" | "world" | "levels";
  game?: string;
  storyboard?: string;
  draft?: string;
  moment?: string;
  level?: string;
  variant?: string;
}

/** What the agent tells the open pages. */
export type StoryEvent =
  | {
      type: "sketch";
      source?: string;
      game: string;
      levelId?: string;
      area: import("../area/types.ts").Area;
    }
  | { type: "changed"; storyboard: string }
  | { type: "notes-changed"; level: string }
  | { type: "palette-changed" }
  | { type: "world-changed" }
  | {
      type: "show";
      storyboard?: string;
      draft?: string;
      moment?: string;
      level?: string;
      variant?: string;
      note?: string;
    };
