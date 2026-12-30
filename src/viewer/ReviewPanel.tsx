import { useMemo, useState } from "react";
import { WalkReview } from "./WalkReview.tsx";
import type { WalkEvidence } from "@/area/walkEvidence.ts";
import type { CheckReport } from "@/area/checks.ts";
import { DesignReadout, type Visit } from "./DesignReadout.tsx";
import { reviewArea } from "@/area/review.ts";
import type { Area } from "@/area/types.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Decision = { verdict: string; evidence: string };
type Answers = Record<string, Decision>;

interface Props {
  game: string;
  area: Area;
  report: CheckReport;
  openNotes: number;
  visit: Visit;
}

export function ReviewPanel(props: Props) {
  const { game, area, report } = props;
  const revision = useMemo(
    () => JSON.stringify([game, area, report.player]),
    [game, area, report.player],
  );
  return <ReviewForm key={revision} {...props} revision={revision} />;
}

function ReviewForm({
  game,
  area,
  report,
  openNotes,
  visit,
  revision,
}: Props & { revision: string }) {
  const review = useMemo(() => reviewArea(area, report), [area, report]);
  const { items, branches, landmarks } = review;
  const storageKey = "blockout.review.v2:" + game + ":" + area.id;
  const [answers, setAnswers] = useState<Answers>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (saved?.revision === revision && saved.answers) return saved.answers;
    } catch {
      /* Private windows can disable storage. */
    }
    return {};
  });
  const [walk, setWalk] = useState<WalkEvidence>();
  const [unsaved, setUnsaved] = useState(false);
  function update(key: string, decision: Decision) {
    const next = { ...answers, [key]: decision };
    setAnswers(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ revision, answers: next }));
      setUnsaved(false);
    } catch {
      setUnsaved(true);
    }
  }
  // New rules can insert rows into a review of an unchanged sketch.
  const keys = items.map((item) => JSON.stringify(item));
  const rows = items.map((item, i) => ({
    ...item,
    verdict: answers[keys[i]]?.verdict || "pending",
    evidence: answers[keys[i]]?.evidence?.trim() || "",
  }));
  const pending = rows.filter((r) => r.verdict === "pending" || !r.evidence).length;
  function download(reviewedAt: string) {
    const data = {
      game,
      areaId: area.id,
      player: report.player,
      reviewedAt,
      walk,
      openNotes,
      pending,
      rows,
      branches,
      landmarks,
      sketch: area,
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    link.download = area.id + ".review.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <details className="mt-6 border-t border-border pt-4">
      <summary className="cursor-pointer font-semibold">
        Design review · {pending} of {items.length} pending · {openNotes} unresolved notes
      </summary>
      <p className="my-3 text-sm text-muted-foreground">
        Pilot · Record a verdict and evidence for each item. This stays in this browser for the
        current draft and never changes the picked variant. Export before revising.
      </p>
      <WalkReview area={area} player={report.player} walk={walk} onChange={setWalk} visit={visit} />
      <DesignReadout area={area} review={review} visit={visit} />
      {rows.map((row, i) => (
        <div
          key={keys[i]}
          className="grid items-center gap-3 border-t border-border py-3 md:grid-cols-2"
        >
          <div className="text-sm">
            <p className="mb-1 text-xs text-muted-foreground">
              {row.source} · {row.rule} · {row.subject}
            </p>
            {row.prompt}{" "}
            {row.accepted && <span className="block">Kept by the designer: {row.accepted}</span>}
            {(row.stopId || row.point) && (
              <button
                type="button"
                className="underline underline-offset-4"
                onClick={() => visit(row)}
              >
                {row.stopId ? "Visit stop" : "Show location"} ↗
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label={"Verdict for " + row.rule + " " + row.subject}
              className="rounded-md border border-input bg-background px-2 text-sm"
              value={row.verdict}
              onChange={(e) =>
                update(keys[i], {
                  ...answers[keys[i]],
                  evidence: answers[keys[i]]?.evidence ?? "",
                  verdict: e.target.value,
                })
              }
            >
              <option value="pending">Pending</option>
              <option value="issue">Needs work</option>
              <option value="clear">Looks good</option>
              <option value="intentional">Intentional</option>
              {row.source !== "playtest" && <option value="false-positive">False positive</option>}
            </select>
            <Input
              className="min-w-40 flex-1"
              aria-label={"Evidence for " + row.rule + " " + row.subject}
              placeholder="Observation or spot note ID"
              value={answers[keys[i]]?.evidence ?? ""}
              onChange={(e) => update(keys[i], { verdict: row.verdict, evidence: e.target.value })}
            />
          </div>
        </div>
      ))}
      {unsaved && <p role="alert">Browser storage unavailable. Export before leaving.</p>}
      <Button variant="outline" onClick={() => download(new Date().toISOString())}>
        Export review and sketch
      </Button>
    </details>
  );
}
