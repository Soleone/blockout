import { createContext } from "react";

export const DraftPrompt = createContext<((text: string) => void) | null>(null);
