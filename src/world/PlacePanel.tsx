import { ArrowLeftRight, Box, Trash2 } from "lucide-react";
import { useState } from "react";
import { InlineEdit } from "@/components/InlineEdit.tsx";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Game } from "@/workspace/types.ts";
import { flipped, suggestedOpening } from "./promises.ts";
import {
  COMPASS,
  type Link,
  LINK_KINDS,
  type Opening,
  type Place,
  type World,
  type WorldChange,
} from "./types.ts";
import { isDirected, linkName } from "./WorldMap.tsx";

const NO_LEVEL = "none";

const measures = [
  { label: "X", field: "at", axis: 0 },
  { label: "Floor height", field: "at", axis: 1 },
  { label: "Z", field: "at", axis: 2 },
  { label: "Width", field: "size", axis: 0 },
  { label: "Height", field: "size", axis: 1 },
  { label: "Depth", field: "size", axis: 2 },
] as const;

/** What a directed link means, read from its `from` side. */
function directionText(link: Link, titleOf: (id: string) => string) {
  const from = titleOf(link.from);
  const to = titleOf(link.to);
  if (link.kind === "drop") return `Falls from ${from} to ${to}`;
  if (link.kind === "shortcut") return `Opened from ${from}`;
  return `Seen from ${from}, looking at ${to}`;
}

function LinkRow({
  link,
  place,
  places,
  disabled,
  onChange,
}: {
  link: Link;
  place: Place;
  places: Place[];
  disabled: boolean;
  onChange: (change: WorldChange) => void;
}) {
  const placeOf = (id: string) => places.find((each) => each.id === id)!;
  const titleOf = (id: string) => placeOf(id).title;
  const other = titleOf(link.from === place.id ? link.to : link.from);
  return (
    <li className="space-y-1.5 border-t border-border pt-3">
      <div className="flex items-center gap-1.5">
        <Select
          value={link.kind}
          disabled={disabled}
          onValueChange={(kind) => kind && onChange({ links: [{ id: link.id, kind }] })}
        >
          <SelectTrigger size="sm" aria-label={`Kind of link to ${other}`}>
            <SelectValue>{linkName(link.kind)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {LINK_KINDS.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {linkName(kind)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="min-w-0 flex-1 truncate text-sm">{other}</span>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          aria-label={`Remove link to ${other}`}
          onClick={() => onChange({ removeLinks: [link.id] })}
        >
          <Trash2 />
        </Button>
      </div>
      <InlineEdit
        value={link.label ?? ""}
        ariaLabel={`Label of the link to ${other}`}
        placeholder="Add a label"
        className="text-sm"
        disabled={disabled}
        onSave={(label) => onChange({ links: [{ id: link.id, label: label || null }] })}
      />
      {isDirected(link.kind) ? (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          {directionText(link, titleOf)}
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => onChange({ links: [flipped(link)] })}
          >
            <ArrowLeftRight data-icon="inline-start" />
            Flip
          </Button>
        </div>
      ) : null}
      {link.opening ? (
        <OpeningFields
          opening={link.opening}
          from={titleOf(link.from)}
          disabled={disabled}
          onChange={(opening) => onChange({ links: [{ id: link.id, opening }] })}
        />
      ) : (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          No opening yet, so levels don't have to fit it.
          <Button
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() =>
              onChange({
                links: [
                  {
                    id: link.id,
                    opening: suggestedOpening(placeOf(link.from), placeOf(link.to)),
                  },
                ],
              })
            }
          >
            Set opening
          </Button>
        </div>
      )}
    </li>
  );
}

function Measure({
  label,
  value,
  min,
  disabled,
  onSave,
}: {
  label: string;
  value: number;
  min?: number;
  disabled: boolean;
  onSave: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  function commit() {
    const next = Number(text);
    if (!text.trim() || !Number.isFinite(next) || (min !== undefined && next < min)) {
      setText(String(value));
    } else if (next !== value) {
      onSave(next);
    }
  }
  return (
    <label className="space-y-1 text-xs text-muted-foreground">
      {label}
      <Input
        type="number"
        step="any"
        value={text}
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      />
    </label>
  );
}

const compassNames = { north: "North", east: "East", south: "South", west: "West" };
const spotLabels = ["X", "Floor height", "Z"];

/** The doorway or window both levels have to share, in world metres. */
function OpeningFields({
  opening,
  from,
  disabled,
  onChange,
}: {
  opening: Opening;
  from: string;
  disabled: boolean;
  onChange: (opening: Opening | null) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="flex w-full items-center justify-between text-xs">
        Opening in world metres
        <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(null)}>
          Clear
        </Button>
      </legend>
      <div className="grid grid-cols-3 gap-2">
        {spotLabels.map((label, axis) => (
          <Measure
            key={`${label}-${opening.at[axis]}`}
            label={label}
            value={opening.at[axis]}
            disabled={disabled}
            onSave={(next) => {
              const at: Opening["at"] = [...opening.at];
              at[axis] = next;
              onChange({ ...opening, at });
            }}
          />
        ))}
        {(["width", "height"] as const).map((field) => (
          <Measure
            key={`${field}-${opening[field]}`}
            label={field === "width" ? "Width" : "Height"}
            value={opening[field]}
            min={0.1}
            disabled={disabled}
            onSave={(next) => onChange({ ...opening, [field]: next })}
          />
        ))}
        <div className="space-y-1 text-xs text-muted-foreground">
          Facing
          <Select
            value={opening.out}
            disabled={disabled}
            onValueChange={(out) => out && onChange({ ...opening, out })}
          >
            <SelectTrigger className="w-full" aria-label={`Facing when leaving ${from}`}>
              <SelectValue>{compassNames[opening.out]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {COMPASS.map((out) => (
                <SelectItem key={out} value={out}>
                  {compassNames[out]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </fieldset>
  );
}

/** Everything about the selected place: what it is, which level builds it, and its links. */
export function PlacePanel({
  world,
  place,
  game,
  disabled,
  onChange,
  onStartLink,
  onOpenLevel,
}: {
  world: World;
  place: Place;
  game: Game;
  disabled: boolean;
  onChange: (change: WorldChange) => void;
  onStartLink: () => void;
  onOpenLevel: (levelId: string) => void;
}) {
  const links = world.links.filter(({ from, to }) => from === place.id || to === place.id);
  const level = game.levels.find(({ id }) => id === place.level);
  const edit = (fields: Omit<NonNullable<WorldChange["places"]>[number], "id">) =>
    onChange({ places: [{ id: place.id, ...fields }] });

  return (
    <aside aria-label={place.title} className="space-y-5 rounded-2xl bg-card p-5 shadow-sm">
      <div className="space-y-1">
        <h2 className="font-heading text-lg font-semibold">
          <InlineEdit
            value={place.title}
            ariaLabel="Place name"
            required
            disabled={disabled}
            onSave={(title) => edit({ title })}
          />
        </h2>
        <InlineEdit
          value={place.brief ?? ""}
          ariaLabel="Place description"
          placeholder="What is this place?"
          multiline
          className="text-sm"
          disabled={disabled}
          onSave={(brief) => edit({ brief: brief || null })}
        />
      </div>

      <div className="flex items-center gap-2">
        <Select
          value={place.level ?? NO_LEVEL}
          disabled={disabled}
          onValueChange={(id) => id && edit({ level: id === NO_LEVEL ? null : id })}
        >
          <SelectTrigger size="sm" aria-label="Level that builds this place">
            <SelectValue>{level?.title ?? "No level yet"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_LEVEL}>No level yet</SelectItem>
            {game.levels.map(({ id, title }) => (
              <SelectItem key={id} value={id}>
                {title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {level ? (
          <Button variant="outline" size="sm" onClick={() => onOpenLevel(level.id)}>
            <Box data-icon="inline-start" />
            Open level
          </Button>
        ) : null}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Position and size in metres</legend>
        <div className="grid grid-cols-3 gap-2">
          {measures.map(({ label, field, axis }) => {
            const value = place[field][axis];
            return (
              <Measure
                key={`${label}-${value}`}
                label={label}
                value={value}
                min={field === "size" ? 1 : undefined}
                disabled={disabled}
                onSave={(next) => {
                  const values: Place["at"] = [...place[field]];
                  values[axis] = next;
                  edit({ [field]: values });
                }}
              />
            );
          })}
        </div>
      </fieldset>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Links</h3>
          <Button
            variant="outline"
            size="sm"
            disabled={disabled || world.places.length < 2}
            onClick={onStartLink}
          >
            Link to a place
          </Button>
        </div>
        {links.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing leads here yet.</p>
        ) : (
          <ul className="space-y-3">
            {links.map((link) => (
              <LinkRow
                key={link.id}
                link={link}
                place={place}
                places={world.places}
                disabled={disabled}
                onChange={onChange}
              />
            ))}
          </ul>
        )}
      </section>

      <Button
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => onChange({ removePlaces: [place.id] })}
      >
        <Trash2 data-icon="inline-start" />
        Remove place
      </Button>
    </aside>
  );
}
