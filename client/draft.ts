export interface DraftTarget {
  readonly prompt: string;
  setPrompt(text: string): void;
}

export function applyImprovement(target: DraftTarget, result: string): string {
  if (!result.trim()) throw new Error("The provider returned an empty response.");
  const previous = target.prompt;
  target.setPrompt(result);
  return previous;
}

export function goalCommand(result: string): string {
  const objective = result.trim().replace(/^\/goal(?:\s+|$)/i, "").trim();
  if (!objective || /^(pause|resume|clear)$/i.test(objective)) throw new Error("The provider did not return a goal objective.");
  return `/goal ${objective}`;
}

export interface Improvement {
  readonly previous: string;
  readonly result: string;
}

/** The last improvement made in a new-agent composer, so its Undo action can restore the draft. */
export function createUndoStore() {
  let value: Improvement | null = null;
  const listeners = new Set<() => void>();
  return {
    get: (): Improvement | null => value,
    set(next: Improvement | null): void { value = next; for (const listener of listeners) listener(); },
    subscribe(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
