import type { AppRoute, Game, LevelGroup } from "./types.ts";

/** Find which game and level group own an area variant id. */
export function findLevelByVariant(
  games: Game[],
  areaId: string,
): { game: Game; level: LevelGroup } | undefined {
  for (const game of games) {
    for (const level of game.levels) {
      if (level.variants.some((v) => v.id === areaId)) {
        return { game, level };
      }
    }
  }
  return undefined;
}

/** Find which game owns a storyboard id. */
export function findGameByStory(games: Game[], storyId: string): Game | undefined {
  return games.find((g) => g.stories.includes(storyId));
}

function defaultGameId(games: Game[]): string {
  return games[0]?.id ?? "default";
}

/** Parse window.location pathname + search into a typed AppRoute, supporting legacy query URLs. */
export function parseRoute(pathname: string, search: string, games: Game[]): AppRoute {
  const fallbackGame = defaultGameId(games);
  const params = new URLSearchParams(search);
  const segments = pathname
    .split("/")
    .map((s) => decodeURIComponent(s.trim()))
    .filter(Boolean);

  if (segments[1] === "world") {
    const game = games.some((g) => g.id === segments[0]) ? segments[0] : fallbackGame;
    return { game, section: "world" };
  }

  // Path-based route: /<game>/<section>/...
  if (segments.length >= 2 && (segments[1] === "stories" || segments[1] === "levels")) {
    const game = games.some((g) => g.id === segments[0]) ? segments[0] : fallbackGame;
    if (segments[1] === "stories") {
      const storyId = segments[2] || undefined;
      const third = segments[3] || undefined;
      if (third === "compare") {
        return { game, section: "stories", storyId, compare: true };
      }
      return {
        game,
        section: "stories",
        storyId,
        variantId: third,
        momentId: params.get("moment") || undefined,
      };
    }
    const levelId = segments[2] || undefined;
    const third = segments[3] || undefined;
    if (third === "compare") {
      return { game, section: "levels", levelId, compare: true };
    }
    return {
      game,
      section: "levels",
      levelId,
      variantId: third,
      noteId: params.get("note") || undefined,
    };
  }

  // Legacy query-param URLs (?area=, ?compare=, ?story=)
  const legacyCompare = params.get("compare");
  if (legacyCompare) {
    const firstId = legacyCompare.split(",")[0]?.trim();
    const hit = firstId ? findLevelByVariant(games, firstId) : undefined;
    return {
      game: hit?.game.id ?? fallbackGame,
      section: "levels",
      levelId: hit?.level.id,
      compare: true,
    };
  }
  const legacyArea = params.get("area")?.trim();
  if (legacyArea) {
    const hit = findLevelByVariant(games, legacyArea);
    return {
      game: hit?.game.id ?? fallbackGame,
      section: "levels",
      levelId: hit?.level.id,
      variantId: legacyArea,
    };
  }
  const legacyStory = params.get("story")?.trim();
  if (legacyStory) {
    const hit = findGameByStory(games, legacyStory);
    return {
      game: hit?.id ?? fallbackGame,
      section: "stories",
      storyId: legacyStory,
      variantId: params.get("draft")?.trim() || undefined,
      momentId: params.get("moment")?.trim() || undefined,
    };
  }

  // Default landing: active game's stories index (or levels if it has no stories).
  const first = games.find((g) => g.id === fallbackGame);
  if (first && first.stories.length === 0 && first.levels.length > 0) {
    return { game: fallbackGame, section: "levels" };
  }
  return {
    game: fallbackGame,
    section: "stories",
  };
}

export type SectionRouteMemory = Record<string, AppRoute>;

export function sectionMemoryKey(gameId: string, section: AppRoute["section"]): string {
  return `${gameId}:${section}`;
}

/** Resolve the target route when clicking a top-level Storyboards/World/Levels tab. */
export function resolveTabRoute(
  current: AppRoute,
  targetSection: AppRoute["section"],
  memory: SectionRouteMemory,
): AppRoute {
  if (current.section === targetSection) {
    return { game: current.game, section: targetSection };
  }
  return (
    memory[sectionMemoryKey(current.game, targetSection)] ?? {
      game: current.game,
      section: targetSection,
    }
  );
}

/** Serialize an AppRoute into a clean path + optional query string. */
export function formatRoute(route: AppRoute): string {
  const enc = encodeURIComponent;
  if (route.section === "world") return `/${enc(route.game)}/world`;
  if (route.section === "stories") {
    const parts = [enc(route.game), "stories"];
    if (route.storyId) {
      parts.push(enc(route.storyId));
      if (route.compare) {
        parts.push("compare");
      } else if (route.variantId) {
        parts.push(enc(route.variantId));
      }
    }
    const query = !route.compare && route.momentId ? `?moment=${enc(route.momentId)}` : "";
    return `/${parts.join("/")}${query}`;
  }
  const parts = [enc(route.game), "levels"];
  if (route.levelId) {
    parts.push(enc(route.levelId));
    if (route.compare) {
      parts.push("compare");
    } else if (route.variantId) {
      parts.push(enc(route.variantId));
    }
  }
  const query = !route.compare && route.noteId ? `?note=${enc(route.noteId)}` : "";
  return `/${parts.join("/")}${query}`;
}
