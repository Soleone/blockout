import { type Draft, MAP, WAY_KINDS } from "./types.ts";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function checkSlug(id: unknown, what: string): asserts id is string {
  if (typeof id !== "string" || !SLUG.test(id)) {
    throw new Error(
      `${what} needs an id in lowercase words with dashes, not ${JSON.stringify(id)}`,
    );
  }
}

function checkText(value: unknown, what: string): void {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${what} is missing`);
}

function checkPoint(x: unknown, y: unknown, what: string): void {
  const inside = (n: unknown, max: number) => typeof n === "number" && n >= 0 && n <= max;
  if (!inside(x, MAP.width) || !inside(y, MAP.height)) {
    throw new Error(`${what} must be at x 0 to ${MAP.width} and y 0 to ${MAP.height}`);
  }
}

function checkUnique(ids: string[], what: string): void {
  const twice = ids.find((id, index) => ids.indexOf(id) !== index);
  if (twice) throw new Error(`Two ${what} have the id ${twice}`);
}

/** Refuses a draft the page couldn't draw. Agents write drafts, so the messages say how to fix them. */
export function checkDraft(draft: Draft): void {
  checkSlug(draft.id, "A draft");
  checkText(draft.title, "The draft's title");
  checkText(draft.idea, "The draft's idea");
  for (const key of ["spaces", "moments", "ways"] as const) {
    if (!Array.isArray(draft[key])) throw new Error(`The draft's ${key} must be a list`);
  }
  if (!draft.moments.length) throw new Error("A draft needs at least one moment");

  for (const moment of draft.moments) {
    checkSlug(moment.id, "A moment");
    checkText(moment.title, `${moment.id}'s title`);
    checkText(moment.text, `${moment.id}'s text`);
    checkPoint(moment.x, moment.y, moment.id);
    if (moment.mood !== undefined) {
      checkText(moment.mood, `${moment.id}'s tag`);
    }
    if (moment.storyboard !== undefined) {
      checkSlug(moment.storyboard, `${moment.id}'s child storyboard`);
    }
    if (typeof moment.minutes !== "number" || !(moment.minutes > 0)) {
      throw new Error(`${moment.id} needs minutes above 0`);
    }
    if (moment.steps !== undefined) {
      if (!Array.isArray(moment.steps)) throw new Error(`${moment.id}'s steps must be a list`);
      for (const step of moment.steps) checkText(step?.text, `The text of a step in ${moment.id}`);
    }
  }
  const ids = draft.moments.map(({ id }) => id);
  checkUnique(ids, "moments");

  for (const space of draft.spaces) {
    if (typeof space.name !== "string") throw new Error("A space needs a name, or an empty one");
    checkPoint(space.x, space.y, space.name);
    checkPoint(space.x + space.w, space.y + space.h, `The far corner of ${space.name}`);
  }
  for (const way of draft.ways) {
    checkText(way.label, "A way's label");
    if (!WAY_KINDS.includes(way.kind)) {
      throw new Error(`${way.label}'s kind must be one of ${WAY_KINDS.join(", ")}`);
    }
    for (const end of [way.from, way.to]) {
      if (!ids.includes(end)) throw new Error(`${way.label} leads to a missing moment: ${end}`);
    }
    for (const [x, y] of way.via ?? []) checkPoint(x, y, `A corner of ${way.label}`);
  }
}
