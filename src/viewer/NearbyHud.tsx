import type { AreaNote } from "@/annotations/types.ts";
import type { Area } from "@/area/types.ts";
import { BeatDot } from "@/story/BeatDot.tsx";
import { stopSlot } from "@/story/palette.ts";
import type { Nearby } from "./nearby.ts";

/** Names the stops and notes around the player, and opens the text of those right next to them. */
export function NearbyHud({
  area,
  notes,
  nearby,
}: {
  area: Area;
  notes: AreaNote[];
  nearby: Nearby[];
}) {
  const rows = nearby.flatMap((item) => {
    const list: { id: string }[] = item.kind === "stop" ? area.stops : notes;
    const index = list.findIndex(({ id }) => id === item.id);
    return index < 0 ? [] : [{ ...item, index }];
  });
  if (!rows.length) return null;
  return (
    <ul
      aria-label="Nearby stops and notes"
      className="pointer-events-none absolute top-14 right-2 flex w-64 max-w-[45%] flex-col gap-1.5 text-sm"
    >
      {rows.map(({ kind, id, index, metres, close }) => {
        const stop = kind === "stop" ? area.stops[index] : undefined;
        const note = kind === "note" ? notes[index] : undefined;
        return (
          <li
            key={`${kind}-${id}`}
            className={`flex items-start gap-2 rounded-md bg-background/90 px-2 py-1.5 text-foreground ${close ? "" : "opacity-80"}`}
          >
            {stop ? (
              <BeatDot slot={stopSlot(stop.kind)} label={index + 1} />
            ) : (
              <span className="shrink-0 rounded bg-chart-2 px-1.5 py-0.5 text-xs font-bold text-background">
                N{index + 1}
              </span>
            )}
            <div className="min-w-0 flex-1">
              {stop ? <p className="truncate font-medium">{stop.name}</p> : null}
              {stop && close && stop.text ? (
                <p className="line-clamp-6 text-muted-foreground">{stop.text}</p>
              ) : null}
              {note ? (
                <p className={close ? "line-clamp-6 whitespace-pre-line" : "truncate"}>
                  {note.text}
                </p>
              ) : null}
              {note && close && note.status === "question" ? (
                <p className="mt-1 line-clamp-6 text-muted-foreground">Question: {note.reply}</p>
              ) : null}
            </div>
            {close ? null : (
              <span className="shrink-0 text-muted-foreground tabular-nums">{metres} m</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
