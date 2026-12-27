export const MOODS = ["quiet", "look", "fight", "wonder"] as const;
export type Mood = (typeof MOODS)[number];

export const WAY_KINDS = ["branch", "secret", "shortcut"] as const;

/** The side view all drafts are drawn in: x to the right, y down. */
export const MAP = { width: 100, height: 50 };

/** One thing the player does inside a moment, and what it teaches them. */
interface Step {
  text: string;
  teaches?: string;
}

export interface Moment {
  id: string;
  title: string;
  text: string;
  mood: Mood;
  /** A guess, for the pacing. */
  minutes: number;
  x: number;
  y: number;
  steps?: Step[];
  /** The id of the 3D level that builds this moment. */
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

/** A way off the main path, between two moments. */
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

export interface Storyboard {
  id: string;
  title: string;
  brief: string;
  /** What every draft has to respect. */
  fixed: string[];
  ideas: string[];
  questions: string[];
  /** The draft the person chose. */
  picked?: string;
  drafts: Draft[];
}

/** What the person has open, so the agent knows what "this" is. */
export interface View {
  page: "story" | "levels";
  game?: string;
  storyboard?: string;
  draft?: string;
  moment?: string;
  level?: string;
  variant?: string;
}

/** What the agent tells the open pages. */
export type StoryEvent =
  | { type: "changed"; storyboard: string }
  | { type: "show"; storyboard: string; draft?: string; moment?: string };
