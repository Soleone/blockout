import type { AreaConnections } from "./connections.ts";

type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Range = [number, number];
/** Axis-aligned box bounds: [x0, x1, y0, y1, z0, z1] in metres. */
export type Bounds = [number, number, number, number, number, number];

type Side = "north" | "south" | "east" | "west" | "top" | "bottom";
export type Tag = "near" | "secret" | "hidden";
export type Material =
  | "stone"
  | "floor"
  | "step"
  | "iron"
  | "wood"
  | "bone"
  | "silver"
  | "chest"
  | "secret";

export interface Opening {
  id?: string;
  /** Span along the wall's horizontal axis (X for north/south walls, Z for east/west walls). */
  u: Range;
  y: Range;
  bars?: number;
}

/** What a box with states is. It decides how it looks and moves, and which Unreal class it becomes. */
export type Mechanism = "door" | "portcullis" | "drawbridge" | "trapdoor" | "crumbling-floor";

export interface BoxPiece {
  id: string;
  type: "box";
  bounds?: Bounds;
  surface?: "wall" | "floor" | "ceiling" | "step" | "support" | "rail" | "trim";
  states?: { closed: Bounds; open: Bounds };
  /** Without it, a box that folds down is a drawbridge and any other a door. */
  mechanism?: Mechanism;
  /** How long it takes to open. A crumbling floor holds this long. */
  seconds?: number;
  material?: Material;
  tag?: Tag;
}

export interface WallPiece {
  id: string;
  type: "wall";
  /** "x" = runs east-west (fixed z); "z" = runs north-south (fixed x). */
  axis: "x" | "z";
  /** Span along the long axis. */
  u: Range;
  /** Vertical span. */
  y: Range;
  /** Thickness span on the perpendicular axis. */
  v: Range;
  openings?: Opening[];
  material?: Material;
  tag?: Tag;
}

export interface BridgePiece {
  id: string;
  type: "bridge";
  from: Vec2;
  to: Vec2;
  /** Top walkable surface height in metres. */
  y: number;
  width: number;
  thickness?: number;
  /** Fractional positions (0..1) along the span where support piers drop to pierFloor. */
  piers?: number[];
  pierFloor?: number;
  pierSize?: number;
  material?: Material;
  tag?: Tag;
}

export interface StairsPiece {
  id: string;
  type: "stairs";
  from: Vec3;
  to: Vec3;
  width: number;
  riser?: number;
  material?: Material;
  tag?: Tag;
}

interface TowerFloor {
  y: number;
  thickness?: number;
  x?: Range;
  z?: Range;
}

interface TowerOpening extends Opening {
  side: "north" | "south" | "east" | "west";
}

export interface TowerPiece {
  id: string;
  type: "tower";
  at: Vec2;
  size: Vec2;
  y: Range;
  wall?: number;
  floors?: TowerFloor[];
  openings?: TowerOpening[];
  belfry?: {
    height: number;
    roof?: number;
    overhang?: number;
  };
  material?: Material;
  tag?: Tag;
}

interface RoomFloor {
  y: number;
  thickness?: number;
  /** Rectangular cutout [x0, x1, z0, z1] for a ladder or drop shaft. */
  hole?: [number, number, number, number];
}

export interface RoomPiece {
  id: string;
  type: "room";
  bounds: Bounds;
  wall?: number;
  openSides?: Side[];
  floors?: RoomFloor[];
  material?: Material;
  tag?: Tag;
}

interface LadderPiece {
  id: string;
  type: "ladder";
  at: Vec2;
  y: Range;
  width?: number;
  facing?: "north" | "south" | "east" | "west";
  tag?: Tag;
}

interface PropPiece {
  id: string;
  type: "prop";
  shape: "bell";
  at: Vec3;
  material?: Material;
  tag?: Tag;
}

export type Piece = (
  | BoxPiece
  | WallPiece
  | BridgePiece
  | StairsPiece
  | TowerPiece
  | RoomPiece
  | LadderPiece
  | PropPiece
) & { place?: string };

export interface Action {
  /** A box with states, or a lift: open is its far end. */
  target: string;
  to: "open" | "close" | "toggle";
}

export interface Interactive {
  place?: string;
  id: string;
  label: string;
  action: string;
  at: Vec3;
  /** The player uses a lever or trigger, steps on a plate and walks into a zone, which can't be seen. */
  kind: "lever" | "lift" | "trigger" | "plate" | "zone";
  /** Short for one action: open this piece. */
  opens?: string;
  /** Everything else it does, in order. */
  does?: Action[];
  /** It does nothing until all of these are so. */
  needs?: { target: string; is: "open" | "closed" }[];
  /** How far a plate or zone reaches from its middle. */
  radius?: number;
  /** Destination point for a lift. */
  to?: Vec3;
  /** Stop id at which this interactive is activated along the route. */
  atStop?: string;
  tag?: Tag;
}

export interface Route {
  id: string;
  kind: "main" | "side";
  points: Vec3[];
  /** Piece ids already open when this walk starts, such as gates that stay open after a reset. */
  opened?: string[];
  /** Interactive ids the player uses on this walk. Without it, every switch the walk passes is used. */
  uses?: string[];
}

interface SightTarget {
  /** Piece/interactive id (aims at its center) or explicit [x, y, z]. */
  target: string | Vec3;
  label: string;
}

export interface Stop {
  id: string;
  name: string;
  text: string;
  at: Vec3;
  look: Vec3;
  route?: string;
  kind?: "main" | "shortcut" | "secret";
  sees?: SightTarget[];
}

interface AreaLight {
  place?: string;
  id: string;
  at: Vec3;
  color?: string;
  range?: number;
}

export interface NamedView {
  id: string;
  label?: string;
  mode: "above" | "walk";
  stop?: string;
  lit?: boolean;
  secrets?: boolean;
  orbit?: { yaw: number; pitch: number; dist: number; target?: Vec3 };
}

/** The designer's answer to a review finding they looked at and mean to keep. */
interface AcceptedFinding {
  rule: string;
  subject: string;
  reason: string;
}

export interface Area extends AreaConnections {
  id: string;
  title: string;
  brief: string;
  /** Approximate orbit center and initial distance for the 3D overview. */
  overview?: { target: Vec3; dist?: number; yaw?: number; pitch?: number };
  pieces: Piece[];
  interactives: Interactive[];
  routes: Route[];
  stops: Stop[];
  lights: AreaLight[];
  views?: NamedView[];
  accepted?: AcceptedFinding[];
}

export interface PlayerSpec {
  height: number;
  eyeHeight: number;
  radius: number;
  walkSpeed: number;
  maxStep: number;
  maxJumpDist: number;
  maxJumpHeight: number;
  maxWalkBetweenStopsSec: number;
}

export const DEFAULT_PLAYER: PlayerSpec = {
  height: 1.9,
  eyeHeight: 1.75,
  radius: 0.35,
  walkSpeed: 6,
  maxStep: 0.45,
  maxJumpDist: 5,
  maxJumpHeight: 0.9,
  maxWalkBetweenStopsSec: 8,
};

export interface ExpandedBox {
  pieceId: string;
  bounds: Bounds;
  material: Material;
  tag?: Tag;
  /** If set, this box only exists when the piece is in this state. */
  state?: "closed" | "open";
  /** What to draw and look through, where that is not the whole box: the bars of a portcullis. */
  look?: Bounds[];
  /** True for non-walkable structural bars or thin details. */
  solid: boolean;
}

export interface ExpandedLadder {
  pieceId: string;
  at: Vec2;
  y: Range;
  width: number;
  facing: "north" | "south" | "east" | "west";
  tag?: Tag;
}

export interface ExpandedProp {
  pieceId: string;
  shape: "bell";
  at: Vec3;
  material: Material;
  tag?: Tag;
}

export interface ExpandedArea {
  boxes: ExpandedBox[];
  ladders: ExpandedLadder[];
  props: ExpandedProp[];
  /** Center position of every piece and interactive, for id-based sightlines and pins. */
  centers: Map<string, Vec3>;
}
