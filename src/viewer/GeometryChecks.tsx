import { Fragment } from "react";
import type { CheckReport, CheckResult } from "@/area/checks.ts";
import type { Visit } from "./DesignReadout.tsx";

export function GeometryChecks({
  report,
  playerSource,
  visit,
}: {
  report: CheckReport;
  playerSource?: string;
  visit: Visit;
}) {
  const { player } = report;
  const facts = report.checks.filter((c) => c.category === "summary");
  const tests = report.checks.filter((c) => c.category !== "summary");
  const failed = tests.filter((c) => !c.ok);
  const passed = tests.filter((c) => c.ok);
  const sightlines = passed.filter((c) => c.category === "sightline");

  const label = ({ label, focus }: CheckResult) =>
    focus ? (
      <button
        type="button"
        className="text-left underline decoration-border underline-offset-4 hover:decoration-current"
        onClick={() => visit(focus)}
      >
        {label}
      </button>
    ) : (
      label
    );
  const row = (c: CheckResult) => (
    <Fragment key={c.id}>
      <dt className="text-muted-foreground">{label(c)}</dt>
      <dd className={c.ok ? undefined : "text-destructive"}>{c.detail}</dd>
    </Fragment>
  );

  return (
    <details>
      <summary className="cursor-pointer font-semibold">
        Geometry checks ·{" "}
        {failed.length > 0 ? (
          <span className="text-destructive">
            {failed.length} of {tests.length} failed
          </span>
        ) : (
          `all ${tests.length} passed`
        )}
      </summary>
      <dl className="mt-3 grid gap-x-6 text-sm sm:grid-cols-[max-content_1fr] sm:gap-y-1.5 [&>dd]:mb-2 sm:[&>dd]:mb-0">
        {failed.map(row)}
        {sightlines.length > 0 && (
          <>
            <dt className="text-muted-foreground">Clear sightlines</dt>
            <dd className="flex flex-wrap gap-x-4 gap-y-1">
              {sightlines.map((c) => (
                <span key={c.id}>{label(c)}</span>
              ))}
            </dd>
          </>
        )}
        {passed.filter((c) => c.category !== "sightline").map(row)}
        {facts.map(row)}
        <dt className="text-muted-foreground">Player</dt>
        <dd>
          {playerSource && `${playerSource} · `}
          {player.height} m tall, {player.radius} m radius, {player.walkSpeed} m/s walk,{" "}
          {player.maxStep} m step, {player.maxJumpDist} m jump
        </dd>
      </dl>
    </details>
  );
}
