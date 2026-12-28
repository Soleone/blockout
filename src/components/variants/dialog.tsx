import { cn } from "cn";
import type * as React from "react";
import { DialogContent } from "@/components/ui/dialog";

/** Anchors the dialog's top edge so height changes (validation messages, async state) don't jump. */
export function AnchoredDialogContent({
  className,
  ...props
}: React.ComponentProps<typeof DialogContent>) {
  return <DialogContent className={cn("top-[18vh] translate-y-0", className)} {...props} />;
}
