"use client";

import { useState, useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { Checklist } from "@/lib/types";
import { loadChecklists, saveChecklists, createChecklist, createItem } from "@/lib/storage";

export type ActiveView = { type: "list"; checklistId: string } | { type: "all" };

const subscribeToHydration = () => () => {};
const getHydratedSnapshot = () => true;
const getServerSnapshot = () => false;

export function useChecklists() {
  const [checklists, setChecklists] = useState<Checklist[]>(() =>
    typeof window === "undefined" ? [] : loadChecklists(),
  );
  const loaded = useSyncExternalStore(subscribeToHydration, getHydratedSnapshot, getServerSnapshot);
  const [activeView, setActiveView] = useState<ActiveView>({ type: "all" });

  // Persist to localStorage on change (debounced)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!loaded) return;
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const saved = saveChecklists(checklists);
      // Successful persistence and reload are covered by Playwright; revisit if save semantics change or that E2E is removed.
      /* v8 ignore else -- @preserve */
      if (!saved) {
        alert("データの保存に失敗しました。ストレージの容量を確認してください。");
      }
    }, 300);
    return () => clearTimeout(saveTimerRef.current);
  }, [checklists, loaded]);

  // --- List operations ---
  const addChecklist = useCallback((name: string): string => {
    const newList = createChecklist(name);
    setChecklists((prev) => [...prev, newList]);
    return newList.id;
  }, []);

  const renameChecklist = useCallback((id: string, name: string) => {
    setChecklists((prev) => prev.map((cl) => (cl.id === id ? { ...cl, name } : cl)));
  }, []);

  const deleteChecklist = useCallback((id: string) => {
    setChecklists((prev) => prev.filter((cl) => cl.id !== id));
  }, []);

  const reorderChecklists = useCallback((fromIndex: number, toIndex: number) => {
    setChecklists((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  // --- Item operations ---
  const addItem = useCallback((checklistId: string, label: string) => {
    setChecklists((prev) =>
      prev.map((cl) =>
        cl.id === checklistId ? { ...cl, items: [...cl.items, createItem(label)] } : cl,
      ),
    );
  }, []);

  const toggleItem = useCallback((checklistId: string, itemId: string) => {
    setChecklists((prev) =>
      prev.map((cl) =>
        cl.id === checklistId
          ? {
              ...cl,
              items: cl.items.map((item) =>
                item.id === itemId ? { ...item, checked: !item.checked } : item,
              ),
            }
          : cl,
      ),
    );
  }, []);

  const deleteItem = useCallback((checklistId: string, itemId: string) => {
    setChecklists((prev) =>
      prev.map((cl) =>
        cl.id === checklistId
          ? { ...cl, items: cl.items.filter((item) => item.id !== itemId) }
          : cl,
      ),
    );
  }, []);

  const reorderItems = useCallback((checklistId: string, fromIndex: number, toIndex: number) => {
    setChecklists((prev) =>
      prev.map((cl) => {
        if (cl.id !== checklistId) return cl;
        const next = [...cl.items];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return { ...cl, items: next };
      }),
    );
  }, []);

  const resetList = useCallback((checklistId: string) => {
    setChecklists((prev) =>
      prev.map((cl) =>
        cl.id === checklistId
          ? { ...cl, items: cl.items.map((item) => ({ ...item, checked: false })) }
          : cl,
      ),
    );
  }, []);

  const resetAll = useCallback(() => {
    setChecklists((prev) =>
      prev.map((cl) => ({
        ...cl,
        items: cl.items.map((item) => ({ ...item, checked: false })),
      })),
    );
  }, []);

  // --- Selection (moves selected to top) ---
  const selectChecklist = useCallback((id: string) => {
    setChecklists((prev) => {
      const idx = prev.findIndex((cl) => cl.id === id);
      // Already-first and unknown ids need no reordering; revisit if selection ordering or the no-match contract changes.
      /* v8 ignore if -- @preserve */
      if (idx <= 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.unshift(moved);
      return next;
    });
    setActiveView({ type: "list", checklistId: id });
  }, []);

  // --- Derived ---
  const selectedChecklist =
    activeView.type === "list"
      ? (checklists.find((cl) => cl.id === activeView.checklistId) ?? null)
      : null;

  return {
    checklists,
    loaded,
    activeView,
    setActiveView,
    selectChecklist,
    selectedChecklist,
    addChecklist,
    renameChecklist,
    deleteChecklist,
    reorderChecklists,
    addItem,
    toggleItem,
    deleteItem,
    reorderItems,
    resetList,
    resetAll,
  };
}
