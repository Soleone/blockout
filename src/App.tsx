import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FolderOpen } from "lucide-react";
import sunkenBellData from "../areas/sunken-bell.json";
import { checkArea } from "@/area/checks.ts";
import { exportAreaHtml } from "@/area/exportHtml.ts";
import type { Area } from "@/area/types.ts";
import { ThemePicker } from "@/components/soleone/theme-picker";
import { Button } from "@/components/ui/button";
import { createAreaViewer, type AreaViewer, type ViewerState } from "@/viewer/scene.ts";

const defaultArea = sunkenBellData as unknown as Area;

export function App() {
  const [area, setArea] = useState<Area>(defaultArea);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [viewerState, setViewerState] = useState<ViewerState>({
    mode: "above",
    lit: false,
    secrets: true,
    selectedStop: 0,
    progress: 0,
  });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<AreaViewer | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const report = useMemo(() => checkArea(area), [area]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const viewer = createAreaViewer(el, area, {
      onStateChange: (next) => setViewerState(next),
    });
    viewerRef.current = viewer;
    return () => {
      viewer.dispose();
      viewerRef.current = null;
    };
  }, [area]);

  const handleOpenFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Area;
      checkArea(parsed);
      setArea(parsed);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not read area JSON");
    }
    e.target.value = "";
  };

  const handleExportHtml = () => {
    const html = exportAreaHtml(area);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${area.id}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto flex min-h-svh max-w-7xl flex-col px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-heading text-3xl font-bold tracking-tight sm:text-4xl">
            {area.title}
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">{area.brief}</p>
          {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              void handleOpenFile(e);
            }}
          />
          <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
            <FolderOpen className="size-4" />
            Open area
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportHtml}>
            <Download className="size-4" />
            Export HTML
          </Button>
          <ThemePicker />
        </div>
      </header>

      <main className="mt-4 grid flex-1 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-3">
          <div
            ref={stageRef}
            className="ld-stage h-[64vh] min-h-[360px] w-full rounded-md border border-border"
            aria-label="3D level design sketch. Drag to orbit or look around."
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={viewerState.mode === "above" ? "default" : "outline"}
              size="sm"
              aria-pressed={viewerState.mode === "above"}
              onClick={() => viewerRef.current?.setMode("above")}
            >
              From above
            </Button>
            <Button
              variant={viewerState.mode === "walk" ? "default" : "outline"}
              size="sm"
              aria-pressed={viewerState.mode === "walk"}
              onClick={() => viewerRef.current?.setMode("walk")}
            >
              Walk it
            </Button>
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(viewerState.progress * 1000)}
              aria-label="Position along route"
              className="h-9 min-w-[160px] flex-1 accent-primary"
              onChange={(e) => viewerRef.current?.setProgress(Number(e.target.value) / 1000)}
            />
            <Button
              variant={viewerState.lit ? "default" : "outline"}
              size="sm"
              aria-pressed={viewerState.lit}
              onClick={() => viewerRef.current?.setLit(!viewerState.lit)}
            >
              Light
            </Button>
            <Button
              variant={viewerState.secrets ? "default" : "outline"}
              size="sm"
              aria-pressed={viewerState.secrets}
              onClick={() => viewerRef.current?.setSecrets(!viewerState.secrets)}
            >
              Secrets
            </Button>
          </div>
        </div>

        <aside className="flex flex-col gap-4">
          <ol className="divide-y divide-border border-t border-border">
            {area.stops.map((stop, idx) => {
              const active = idx === viewerState.selectedStop;
              const titleColor =
                stop.kind === "secret"
                  ? "text-destructive"
                  : stop.kind === "shortcut"
                    ? "text-foreground"
                    : "text-primary";
              return (
                <li key={stop.id}>
                  <button
                    type="button"
                    className="block w-full py-2.5 text-left"
                    onClick={() => viewerRef.current?.selectStop(idx)}
                  >
                    <span className={`font-medium ${titleColor}`}>
                      {idx + 1}. {stop.name}
                    </span>
                    {active ? (
                      <span className="mt-1 block text-sm text-muted-foreground">{stop.text}</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ol>

          {area.interactives.length > 0 ? (
            <div className="space-y-2 border-t border-border pt-3">
              <h2 className="font-heading text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Interactives
              </h2>
              <ul className="space-y-1.5 text-sm">
                {area.interactives.map((inter) => (
                  <li key={inter.id}>
                    <span className="font-medium text-foreground">{inter.label}:</span>{" "}
                    <span className="text-muted-foreground">{inter.action}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      </main>

      <section className="mt-8 border-t border-border pt-6 pb-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-heading text-xl font-semibold">Checked against the geometry</h2>
          <p className="text-sm text-muted-foreground">
            Player: {report.player.height} m tall, {report.player.walkSpeed} m/s walk,{" "}
            {report.player.maxStep} m step, {report.player.maxJumpDist} m jump
          </p>
        </div>
        <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
          {report.checks.map((c) => (
            <div key={c.id} className="border-t border-border py-2">
              <dt className="text-xs text-muted-foreground">{c.label}</dt>
              <dd
                className={`text-sm font-semibold ${c.ok ? "text-foreground" : "text-destructive"}`}
              >
                {c.detail}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
