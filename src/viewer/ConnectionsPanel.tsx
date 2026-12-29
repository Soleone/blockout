import { useState, type CSSProperties } from "react";
import {
  connectionOverlay,
  parseKitSummary,
  worldContext,
  type NamedExit,
} from "@/area/connections.ts";
import type { Area } from "@/area/types.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const fields = ["X", "Elevation", "Z", "Width", "Height", "Outward angle"] as const;

export function ConnectionList({ area, focus }: { area: Area; focus: (id: string) => void }) {
  return (
    <ul className="space-y-1">
      {connectionOverlay(area).exits.map((exit) => (
        <li key={exit.id}>
          <button
            type="button"
            className="w-full rounded border px-2 py-1 text-left text-sm hover:bg-muted"
            onClick={() => focus(exit.id)}
          >
            <strong>{exit.id}</strong> · {exit.status}
            <br />
            <span className="text-muted-foreground">
              {exit.width} × {exit.height} m · {exit.at[1]} m elevation
              {exit.to ? " · " + exit.to : ""}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ConnectionsEditor({
  area,
  change,
  focus,
  linkedProject,
}: {
  area: Area;
  change: (area: Area) => void;
  focus: (id: string) => void;
  linkedProject?: string;
}) {
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [catalog, setCatalog] = useState<ReturnType<typeof parseKitSummary>>();
  const [place, setPlace] = useState("");
  const selectedStyle = area.places?.[place];
  const exits = area.exits ?? [];
  const exit = exits.find((item) => item.id === selected);
  const peers =
    area.worldContext?.exits.filter((peer) => peer.area !== area.worldContext?.subject) ?? [];
  const availableKits = Object.keys(catalog?.kits ?? {});
  const kit = area.kit && catalog?.kits[area.kit];
  const normalizeProject = (value: string) =>
    value
      .replaceAll("\\", "/")
      .replace(/^\/mnt\/([a-z])\//i, "$1:/")
      .replace(/\/$/, "")
      .toLowerCase();
  const snapshotProject = area.worldContext && normalizeProject(area.worldContext.project);
  const normalizedLink = linkedProject && normalizeProject(linkedProject);
  const stale =
    snapshotProject &&
    normalizedLink &&
    snapshotProject !== normalizedLink &&
    snapshotProject.slice(0, snapshotProject.lastIndexOf("/")) !== normalizedLink;
  function update(next: NamedExit) {
    change({
      ...area,
      exits: exits.map((item) => (item.id === selected ? next : item)),
      entryExit: area.entryExit === selected ? next.id : area.entryExit,
    });
    setSelected(next.id);
  }
  function add() {
    let n = 1;
    while (exits.some((item) => item.id === "exit." + n)) n += 1;
    const next: NamedExit = { id: "exit." + n, at: [0, 0, 0], out: [1, 0], width: 2, height: 2.5 };
    change({ ...area, exits: [...exits, next] });
    setSelected(next.id);
  }
  const openings = area.pieces.flatMap((piece) =>
    piece.type === "wall"
      ? (piece.openings ?? [])
          .filter((opening) => !opening.bars)
          .map((opening, i) => ({
            label: piece.id + "/" + (opening.id ?? i + 1),
            at: (piece.axis === "x"
              ? [(opening.u[0] + opening.u[1]) / 2, opening.y[0], (piece.v[0] + piece.v[1]) / 2]
              : [
                  (piece.v[0] + piece.v[1]) / 2,
                  opening.y[0],
                  (opening.u[0] + opening.u[1]) / 2,
                ]) as NamedExit["at"],
            out: (piece.axis === "x"
              ? [0, Math.sign(exit?.out[1] || 1)]
              : [Math.sign(exit?.out[0] || 1), 0]) as NamedExit["out"],
            width: opening.u[1] - opening.u[0],
            height: opening.y[1] - opening.y[0],
          }))
      : [],
  );
  const control = "mt-1 h-8 w-full rounded border bg-background px-2";
  return (
    <details className="space-y-3 rounded border p-2">
      <summary className="cursor-pointer font-medium">Connections and kit</summary>
      <div className="grid gap-2 text-sm">
        <label>
          Kit
          <Input
            key={area.kit}
            defaultValue={area.kit}
            placeholder="Inherit"
            list="area-kit-ids"
            onBlur={(e) => {
              const id = e.target.value.trim() || undefined;
              if (id !== area.kit) change({ ...area, kit: id });
            }}
          />
          <datalist id="area-kit-ids">
            {availableKits.map((id) => (
              <option key={id} value={id} />
            ))}
          </datalist>
        </label>
        <label className="text-muted-foreground">
          Load kit catalog{" "}
          <Input
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                setCatalog(parseKitSummary(JSON.parse(await file.text())));
                setError("");
              } catch {
                setError("Choose a BuildYard kit catalog summary");
              }
            }}
          />
        </label>
        {catalog && area.kit && (!kit || !kit.available) && (
          <p role="status">Kit {area.kit} is unavailable in this catalog.</p>
        )}
        {kit && (
          <div className="space-y-1">
            {kit.description && <p>{kit.description}</p>}
            <ul>
              {Object.entries(kit.surfaces).map(([slot, look]) => (
                <li key={slot} className="flex items-center gap-1.5">
                  {catalog?.looks?.[look.value]?.tint && (
                    <span
                      aria-hidden
                      className="ld-kit-swatch size-3 rounded-sm border"
                      style={{ "--kit-tint": catalog.looks[look.value].tint } as CSSProperties}
                    />
                  )}
                  {slot} · {look.value}
                  {look.via ? " from " + look.via : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
        {area.places && (
          <label>
            Place style
            <select className={control} value={place} onChange={(e) => setPlace(e.target.value)}>
              <option value="">Choose a place</option>
              {Object.keys(area.places).map((id) => (
                <option key={id}>{id}</option>
              ))}
            </select>
          </label>
        )}
        {selectedStyle && (
          <ul>
            {selectedStyle.kit && <li>Base kit · {selectedStyle.kit}</li>}
            {Object.entries(selectedStyle.surfaces ?? {}).map(([slot, value]) => (
              <li key={slot}>
                {slot} · {value}
              </li>
            ))}
            {selectedStyle.clearPools?.length ? (
              <li>Cleared pools · {selectedStyle.clearPools.join(", ")}</li>
            ) : null}
            {selectedStyle.mix?.map((item, i) => (
              <li key={i}>
                {item.from} ·{" "}
                {[
                  ...(item.take.surfaces ?? []),
                  ...Object.entries(item.take.pools ?? {}).map(
                    ([kind, ids]) => kind + " " + (ids === "*" ? "all" : ids.join(", ")),
                  ),
                ].join(" · ")}
                {item.weight ? " × " + item.weight : ""}
              </li>
            ))}
          </ul>
        )}
        <label className="text-muted-foreground">
          Load world context{" "}
          <Input
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                change({
                  ...area,
                  worldContext: worldContext.parse(JSON.parse(await file.text())),
                });
                setError("");
              } catch {
                setError("Choose a BuildYard blockout-context snapshot");
              }
            }}
          />
        </label>
        {area.worldContext && (
          <p>
            {stale ? "Snapshot is from a different linked project. " : ""}
            {area.worldContext.map}{" "}
            {area.worldContext.capturedAt && " · " + area.worldContext.capturedAt}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <ConnectionList
          area={area}
          focus={(id) => {
            setSelected(id);
            focus(id);
          }}
        />
        <Button size="sm" variant="outline" onClick={add}>
          Add exit
        </Button>
        {exit && (
          <div className="grid gap-2" key={exit.id}>
            <label>
              ID{" "}
              <Input
                defaultValue={exit.id}
                onBlur={(e) => {
                  const id = e.target.value.trim();
                  if (id && id !== exit.id) update({ ...exit, id });
                }}
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {fields.map((field, i) => (
                <label key={field}>
                  {field}
                  <Input
                    key={JSON.stringify(exit)}
                    type="number"
                    step="any"
                    defaultValue={
                      [
                        ...exit.at,
                        exit.width,
                        exit.height,
                        (Math.atan2(exit.out[1], exit.out[0]) * 180) / Math.PI,
                      ][i]
                    }
                    onBlur={(e) => {
                      const value = e.currentTarget.valueAsNumber;
                      if (
                        !Number.isFinite(value) ||
                        ((i === 3 || i === 4) && value <= 0) ||
                        e.target.value === e.target.defaultValue
                      )
                        return;
                      if (i < 3) {
                        const at: NamedExit["at"] = [...exit.at];
                        at[i] = value;
                        update({ ...exit, at });
                      } else if (i === 3) update({ ...exit, width: value });
                      else if (i === 4) update({ ...exit, height: value });
                      else
                        update({
                          ...exit,
                          out: [
                            Math.cos((value * Math.PI) / 180),
                            Math.sin((value * Math.PI) / 180),
                          ],
                        });
                    }}
                  />
                </label>
              ))}
            </div>
            {openings.length > 0 && (
              <label>
                Snap to opening
                <select
                  className={control}
                  value=""
                  onChange={(e) => {
                    const opening = openings[Number(e.target.value)];
                    if (!opening) return;
                    const { label: _label, ...geometry } = opening;
                    update({ ...exit, ...geometry });
                  }}
                >
                  <option value="">Choose an opening</option>
                  {openings.map((item, i) => (
                    <option key={item.label} value={i}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Destination{" "}
              <Input
                key={exit.to}
                defaultValue={exit.to}
                list="neighbor-exits"
                placeholder="area/exit"
                onBlur={(e) => {
                  const to = e.target.value.trim() || undefined;
                  if (to !== exit.to) update({ ...exit, to });
                }}
              />
              <datalist id="neighbor-exits">
                {peers.map((peer) => (
                  <option key={peer.address}>{peer.address}</option>
                ))}
              </datalist>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={area.entryExit === exit.id}
                onChange={(e) =>
                  change({ ...area, entryExit: e.target.checked ? exit.id : undefined })
                }
              />{" "}
              Entry exit
            </label>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                change({
                  ...area,
                  exits: exits.filter((item) => item !== exit),
                  entryExit: area.entryExit === exit.id ? undefined : area.entryExit,
                });
                setSelected("");
              }}
            >
              Remove exit
            </Button>
          </div>
        )}
      </div>
    </details>
  );
}
