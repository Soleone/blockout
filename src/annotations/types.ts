import type { Area, Interactive, NamedView, Piece, Route, Stop, Vec3 } from "../area/types.ts";

type NoteStatus = "open" | "done" | "question";

export interface NoteCamera {
  mode: "above" | "walk";
  position: Vec3;
  lookAt: Vec3;
  orbit?: {
    yaw: number;
    pitch: number;
    dist: number;
    target: Vec3;
  };
  walk?: {
    progress: number;
    stopId?: string;
    lookYaw: number;
    lookPitch: number;
    free?: {
      position: Vec3;
      yaw: number;
      pitch: number;
    };
  };
}

export interface AreaNote {
  id: string;
  createdAt: string;
  author?: string;
  text: string;
  status: NoteStatus;
  /** World-space point [x, y, z] where the user clicked or tapped. */
  point: Vec3;
  /** Piece or interactive ID hit by the raycast, if any. */
  pieceId?: string;
  /** Where the user stood and looked when leaving the note. */
  camera: NoteCamera;
  /** Relative path to before-view PNG beside the notes file, or data URL in standalone mode. */
  beforeImage?: string;
  /** Relative path to after-view PNG beside the notes file. */
  afterImage?: string;
  /** Agent's one-line summary of what changed (when done) or follow-up question (when question). */
  reply?: string;
  resolvedAt?: string;
  /** Relative path to per-note AreaPatch JSON for reverting this note's changes. */
  patchFile?: string;
}

export interface NotesFile {
  areaId: string;
  notes: AreaNote[];
}

export interface CollectionPatch<T extends { id: string }> {
  updated: { id: string; before: T; after: T }[];
  added: T[];
  removed: T[];
}

export interface AreaPatch {
  pieces?: CollectionPatch<Piece>;
  interactives?: CollectionPatch<Interactive>;
  routes?: CollectionPatch<Route>;
  stops?: CollectionPatch<Stop>;
  lights?: CollectionPatch<Area["lights"][number]>;
  views?: CollectionPatch<NamedView>;
  scalars?: {
    title?: { before: string; after: string };
    brief?: { before: string; after: string };
    overview?: { before: Area["overview"]; after: Area["overview"] };
  };
}
