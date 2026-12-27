import { Check, ChevronDown, Columns3, CopyPlus, GitFork, Lock, Unlock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface VariantOption {
  id: string;
  label: string;
}

/** Unified variant status, lock-in, and alternate-switcher used by both Storyboards and Levels. */
export function VariantMenu({
  variants,
  activeId,
  pickedId,
  compareMode,
  busy = false,
  onSelect,
  onCompare,
  onPick,
  onUnpick,
  onDuplicate,
}: {
  variants: VariantOption[];
  activeId?: string;
  pickedId?: string;
  compareMode: boolean;
  busy?: boolean;
  onSelect: (id: string) => void;
  onCompare: () => void;
  onPick: (id: string) => void;
  onUnpick: () => void;
  onDuplicate: (id: string) => void;
}) {
  if (variants.length === 0) return null;

  const isLockedHere = !compareMode && Boolean(activeId && pickedId === activeId);
  const viewingAlternate = !compareMode && Boolean(pickedId && activeId && pickedId !== activeId);

  if (compareMode) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {pickedId ? (
          <Button variant="outline" size="sm" onClick={() => onSelect(pickedId)}>
            <Lock data-icon="inline-start" />
            Back to locked
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {isLockedHere ? (
        <Badge variant="secondary">
          <Lock data-icon="inline-start" />
          Locked
        </Badge>
      ) : viewingAlternate && activeId && pickedId ? (
        <>
          <Badge variant="outline">Alternate</Badge>
          <Button variant="outline" size="sm" onClick={() => onSelect(pickedId)}>
            Back to locked
          </Button>
          <Button size="sm" disabled={busy} onClick={() => onPick(activeId)}>
            <Lock data-icon="inline-start" />
            Lock this instead
          </Button>
        </>
      ) : activeId ? (
        <>
          {variants.length > 1 ? (
            <Button variant="outline" size="sm" onClick={onCompare}>
              <Columns3 data-icon="inline-start" />
              Compare ({variants.length})
            </Button>
          ) : null}
          <Button size="sm" disabled={busy} onClick={() => onPick(activeId)}>
            <Lock data-icon="inline-start" />
            Lock in
          </Button>
        </>
      ) : null}

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="outline" size="sm" disabled={busy}>
              <GitFork data-icon="inline-start" />
              Variants ({variants.length})
              <ChevronDown data-icon="inline-end" />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Variants</DropdownMenuLabel>
            {variants.map((variant) => {
              const isPicked = variant.id === pickedId;
              const isCurrent = variant.id === activeId;
              return (
                <DropdownMenuItem key={variant.id} onClick={() => onSelect(variant.id)}>
                  {isPicked ? (
                    <Lock className="size-3.5 text-primary" />
                  ) : (
                    <GitFork className="size-3.5 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{variant.label}</span>
                  {isCurrent ? <Check className="size-3.5 text-muted-foreground" /> : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>

          <DropdownMenuSeparator />

          {variants.length > 1 ? (
            <DropdownMenuItem onClick={onCompare}>
              <Columns3 className="size-3.5" />
              Compare all variants
            </DropdownMenuItem>
          ) : null}
          {activeId ? (
            <DropdownMenuItem onClick={() => onDuplicate(activeId)}>
              <CopyPlus className="size-3.5" />
              Duplicate as new variant
            </DropdownMenuItem>
          ) : null}
          {pickedId ? (
            <DropdownMenuItem onClick={onUnpick}>
              <Unlock className="size-3.5" />
              Unlock (return to exploring)
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
