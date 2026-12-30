import type { reviewArea, ReviewItem } from "@/area/review.ts";
import type { Area } from "@/area/types.ts";

export type Visit = (focus: Pick<ReviewItem, "stopId" | "look" | "point">) => void;

export function DesignReadout({
  area,
  review,
  visit,
}: {
  area: Area;
  review: ReturnType<typeof reviewArea>;
  visit: Visit;
}) {
  const { branches, landmarks } = review;
  const name = (id: string) => area.stops.find((s) => s.id === id)?.name ?? id;
  return (
    <div className="my-4 space-y-4 text-sm">
      <section>
        <h3 className="font-semibold">Route choices</h3>
        {!branches.length ? (
          <p className="text-muted-foreground">No side paths drawn.</p>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted-foreground">
              Walking time only. Ends within 1 m of the main path count as links. Test gates, climbs
              and lifts in play.
            </p>
            {branches.map((b) => (
              <div key={b.id} className="flex flex-wrap items-baseline gap-x-2 py-1">
                <button
                  className="underline underline-offset-4"
                  onClick={() =>
                    visit({ point: area.routes.find((r) => r.id === b.id)?.points[0] })
                  }
                >
                  {b.id} ↗
                </button>
                <span>
                  {b.kind} · {b.seconds.toFixed(1)} s
                  {b.saved !== undefined &&
                    ` · ${Math.abs(b.saved).toFixed(1)} s ${b.saved < 0 ? "longer" : "shorter"} than main`}
                </span>
                {b.stops.map((id) => (
                  <button
                    key={id}
                    className="text-xs underline underline-offset-4"
                    onClick={() => visit({ stopId: id })}
                  >
                    {name(id)}
                  </button>
                ))}
              </div>
            ))}
          </>
        )}
      </section>
      {landmarks.length > 0 && (
        <section>
          <h3 className="font-semibold">Reveals along the main path</h3>
          <p className="mb-2 text-xs text-muted-foreground">
            Clear or blocked from eye height with gates closed, in walking order. Select a cell to
            look at the target.
          </p>
          <div className="overflow-x-auto">
            <table className="text-left text-xs">
              <thead>
                <tr>
                  <th className="pr-4">Target</th>
                  {landmarks[0].views.map((v) => (
                    <th className="min-w-24 px-2 py-1" key={v.stopId}>
                      {name(v.stopId)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {landmarks.map((l) => (
                  <tr className="border-t border-border" key={l.id}>
                    <th className="pr-4 font-medium">{l.id}</th>
                    {l.views.map((v) => (
                      <td key={v.stopId} className="p-0.5">
                        <button
                          className={`w-full rounded px-2 py-2 text-left hover:underline ${v.blocker ? "bg-muted text-muted-foreground" : "bg-primary/10 text-foreground"}`}
                          title={v.blocker ? "Blocked by " + v.blocker : "Clear line to " + l.id}
                          aria-label={
                            name(v.stopId) +
                            " to " +
                            l.id +
                            " · " +
                            (v.blocker ? "blocked by " + v.blocker : "clear")
                          }
                          onClick={() => visit({ stopId: v.stopId, look: l.look })}
                        >
                          {v.blocker
                            ? "Blocked"
                            : v.stopId === l.first
                              ? "First view"
                              : v.stopId === l.returns
                                ? "Returns"
                                : "Clear"}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
