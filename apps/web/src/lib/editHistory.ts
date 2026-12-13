import { useCallback, useRef } from "react";

const MAX = 40;

/** Simple undo stack for serializable snapshots (e.g. region lists). */
export function useSnapshotHistory<T>() {
  const undoStack = useRef<T[]>([]);
  const redoStack = useRef<T[]>([]);

  const push = useCallback((snapshot: T) => {
    undoStack.current.push(snapshot);
    if (undoStack.current.length > MAX) undoStack.current.shift();
    redoStack.current = [];
  }, []);

  const undo = useCallback((current: T): T | null => {
    const prev = undoStack.current.pop();
    if (!prev) return null;
    redoStack.current.push(current);
    return prev;
  }, []);

  const redo = useCallback((current: T): T | null => {
    const next = redoStack.current.pop();
    if (!next) return null;
    undoStack.current.push(current);
    return next;
  }, []);

  const reset = useCallback(() => {
    undoStack.current = [];
    redoStack.current = [];
  }, []);

  const canUndo = useCallback(() => undoStack.current.length > 0, []);
  const canRedo = useCallback(() => redoStack.current.length > 0, []);

  return { push, undo, redo, reset, canUndo, canRedo };
}