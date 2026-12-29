import { ArrowUpRight, GitFork, Lock } from "lucide-react";
import type { ReactNode } from "react";

export type IndexCardState =
  | { kind: "locked"; label?: string }
  | { kind: "exploring"; count: number }
  | { kind: "draft"; empty?: boolean };

export function IndexHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex min-h-14 items-center justify-between gap-4">
      <div className="min-w-0 space-y-1">
        <h1 className="font-heading text-3xl font-bold tracking-tight">{title}</h1>
        <p className="truncate text-sm text-muted-foreground">{subtitle}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}

export function IndexGrid({ children }: { children: ReactNode }) {
  return <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">{children}</ul>;
}

function StatePill({ state }: { state: IndexCardState }) {
  if (state.kind === "locked") {
    return (
      <span className="inline-flex max-w-44 items-center gap-1.5 rounded-full bg-primary/90 px-2.5 py-1 text-xs font-medium text-primary-foreground shadow-sm backdrop-blur-md">
        <Lock className="size-3 shrink-0" />
        <span className="truncate">{state.label ? state.label : "Locked"}</span>
      </span>
    );
  }
  if (state.kind === "exploring") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-background/80 px-2.5 py-1 text-xs font-medium text-foreground shadow-xs backdrop-blur-md">
        <GitFork className="size-3 shrink-0 text-primary" />
        <span>{state.count} variants</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-background/75 px-2.5 py-1 text-xs font-medium text-muted-foreground backdrop-blur-md">
      <span className="size-1.5 rounded-full bg-muted-foreground/60" />
      <span>{state.empty ? "Empty" : "Draft"}</span>
    </span>
  );
}

export function IndexCard({
  title,
  brief,
  state,
  preview,
  meta,
  onClick,
}: {
  title: string;
  brief?: string;
  state: IndexCardState;
  preview: ReactNode;
  meta?: ReactNode;
  onClick: () => void;
}) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onClick}
        className="group relative flex h-full w-full flex-col overflow-hidden rounded-2xl bg-card/85 text-left shadow-sm outline-none transition-all duration-300 ease-out hover:-translate-y-1 hover:bg-card hover:shadow-xl focus-visible:ring-2 focus-visible:ring-ring active:translate-y-0"
      >
        <div className="relative aspect-video w-full overflow-hidden bg-muted/50">
          <div className="h-full w-full transition-transform duration-500 ease-out group-hover:scale-105">
            {preview}
          </div>
          <div className="ld-card-vignette pointer-events-none absolute inset-x-0 bottom-0 h-16" />
          <div className="pointer-events-none absolute top-3 right-3">
            <StatePill state={state} />
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-1.5 px-5 pt-2.5 pb-5">
          <div className="flex items-start justify-between gap-2">
            <h2 className="truncate font-heading text-lg font-semibold tracking-tight text-foreground transition-colors duration-200 group-hover:text-primary">
              {title}
            </h2>
            <ArrowUpRight className="mt-1 size-4 shrink-0 -translate-x-1 text-muted-foreground opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:text-primary group-hover:opacity-100" />
          </div>

          {brief ? (
            <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{brief}</p>
          ) : (
            <p className="text-sm text-muted-foreground/60">No brief yet</p>
          )}

          <div className="mt-auto flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-xs text-muted-foreground">
            {meta}
          </div>
        </div>
      </button>
    </li>
  );
}
