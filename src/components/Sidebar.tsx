"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { motion } from "framer-motion";
import type { Checklist } from "@/lib/types";
import type { ActiveView } from "@/hooks/useChecklists";

interface SidebarProps {
  checklists: Checklist[];
  activeView: ActiveView;
  onSelect: (id: string) => void;
  onAdd: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}

interface SidebarListPresentationProps {
  checklists: Checklist[];
  showAll: boolean;
  setShowAll: Dispatch<SetStateAction<boolean>>;
  renderChecklist: (checklist: Checklist) => ReactNode;
}

// E2E contracts: "shows seed checklists in sidebar", "selecting a checklist displays its items",
// and "show more / collapse". Reassess if those E2E cases are removed or list-window behavior changes.
/* v8 ignore next -- @preserve */
function SidebarListPresentation({
  checklists,
  showAll,
  setShowAll,
  renderChecklist,
}: SidebarListPresentationProps) {
  const hasMore = checklists.length > 2;
  const visibleLists = showAll ? checklists : checklists.slice(0, 2);

  return (
    <>
      {visibleLists.map(renderChecklist)}
      {hasMore && (
        <div className="border-t border-stone-200 pt-1">
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="flex w-full items-center justify-center rounded-lg px-3 py-2 text-xs font-medium text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            {showAll ? "折りたたむ" : `残り${checklists.length - 2}件を表示`}
          </button>
        </div>
      )}
    </>
  );
}

interface SidebarCreateEntryProps {
  checklists: Checklist[];
  showAll: boolean;
  onCreate: () => void;
}

// E2E contracts: "show more / collapse" and "adding a new checklist via sidebar".
// Reassess if those E2E cases or fold rules change.
/* v8 ignore next -- @preserve */
function SidebarCreateEntry({ checklists, showAll, onCreate }: SidebarCreateEntryProps) {
  const hasMore = checklists.length > 2;
  return checklists.length > 0 && (showAll || !hasMore) ? (
    <button
      type="button"
      onClick={onCreate}
      className="flex items-center gap-2 rounded-xl border-2 border-dashed border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-500 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 active:bg-blue-100"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <line x1="7" y1="2" x2="7" y2="12" />
        <line x1="2" y1="7" x2="12" y2="7" />
      </svg>
      新規リスト
    </button>
  ) : null;
}

export default function Sidebar({
  checklists,
  activeView,
  onSelect,
  onAdd,
  onRename,
  onDelete,
}: SidebarProps) {
  const [showNewInput, setShowNewInput] = useState(false);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  const [showAll, setShowAll] = useState(false);

  const newInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (showNewInput) newInputRef.current?.focus();
  }, [showNewInput]);

  useEffect(() => {
    if (editingId) editInputRef.current?.focus();
  }, [editingId]);

  const handleNewSubmit = useCallback(() => {
    const trimmed = newName.trim();
    if (trimmed) {
      onAdd(trimmed);
      setNewName("");
      setShowNewInput(false);
    }
  }, [newName, onAdd]);

  const handleEditSubmit = useCallback(
    (id: string) => {
      const trimmed = editingName.trim();
      if (trimmed) {
        onRename(id, trimmed);
      }
      setEditingId(null);
    },
    [editingName, onRename],
  );

  const handleDelete = useCallback(
    (name: string, id: string) => {
      if (window.confirm(`「${name}」を削除しますか？`)) {
        onDelete(id);
      }
    },
    [onDelete],
  );

  const handleCancelNew = useCallback(() => {
    setShowNewInput(false);
    setNewName("");
  }, []);

  const totalItems = checklists.reduce((acc, cl) => acc + cl.items.length, 0);
  const checkedItems = checklists.reduce(
    (acc, cl) => acc + cl.items.filter((i) => i.checked).length,
    0,
  );

  const handleShowNewInput = useCallback(() => setShowNewInput(true), []);
  const suppressChecklistClick = useRef(false);
  const renameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const renamePointerStart = useRef<{ x: number; y: number } | null>(null);

  const clearRenameTimer = useCallback(() => {
    if (renameTimer.current) clearTimeout(renameTimer.current);
    renameTimer.current = null;
    renamePointerStart.current = null;
  }, []);

  useEffect(() => () => clearRenameTimer(), [clearRenameTimer]);

  const renderChecklist = (cl: Checklist) => {
    const isActive = activeView.type === "list" && activeView.checklistId === cl.id;
    const isEditing = editingId === cl.id;
    const checkedCount = cl.items.filter((i) => i.checked).length;
    return (
      <div key={cl.id} className="relative overflow-hidden rounded-xl">
        <div
          className="absolute inset-0 flex items-center justify-end rounded-xl bg-red-500 pr-4"
          aria-hidden="true"
        >
          <span className="text-xs font-medium text-white">削除</span>
        </div>
        <motion.div
          drag={isEditing ? false : "x"}
          dragDirectionLock
          dragConstraints={{ left: -200, right: 0 }}
          dragElastic={{ left: 0.05, right: 0 }}
          dragSnapToOrigin
          onDragStart={() => {
            clearRenameTimer();
            suppressChecklistClick.current = true;
          }}
          onDragEnd={(_event, info) => {
            if (info.offset.x < -120) handleDelete(cl.name, cl.id);
          }}
          onPointerDownCapture={() => {
            suppressChecklistClick.current = false;
          }}
          onPointerDown={(event) => {
            if (isEditing || event.button !== 0) return;
            clearRenameTimer();
            renamePointerStart.current = { x: event.clientX, y: event.clientY };
            renameTimer.current = setTimeout(() => {
              suppressChecklistClick.current = true;
              setEditingId(cl.id);
              setEditingName(cl.name);
              renameTimer.current = null;
            }, 600);
          }}
          onPointerMove={(event) => {
            const start = renamePointerStart.current;
            if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) {
              clearRenameTimer();
            }
          }}
          onPointerUp={clearRenameTimer}
          onPointerCancel={clearRenameTimer}
          onPointerLeave={clearRenameTimer}
          onContextMenu={(event) => {
            if (!isEditing) event.preventDefault();
          }}
          onClickCapture={(event) => {
            if (event.detail > 0 && suppressChecklistClick.current) {
              event.preventDefault();
              event.stopPropagation();
              suppressChecklistClick.current = false;
            }
          }}
          className={`relative flex items-center gap-0.5 px-1 transition-colors ${
            isActive ? "bg-blue-50 ring-1 ring-blue-200" : "bg-white hover:bg-stone-100"
          }`}
          style={{ touchAction: "pan-y" }}
        >
          {isEditing ? (
            <input
              ref={editInputRef}
              value={editingName}
              onChange={(e) => setEditingName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleEditSubmit(cl.id);
                if (e.key === "Escape") setEditingId(null);
              }}
              onBlur={() => handleEditSubmit(cl.id)}
              className="h-8 flex-1 rounded-lg border border-stone-300 bg-white px-2 text-sm outline-none transition-colors focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              aria-label="リスト名を編集"
            />
          ) : (
            <button
              type="button"
              onClick={() => onSelect(cl.id)}
              onKeyDown={(event) => {
                if (event.key === "F2") {
                  event.preventDefault();
                  setEditingId(cl.id);
                  setEditingName(cl.name);
                }
                if (event.key === "Delete" || event.key === "Backspace") {
                  event.preventDefault();
                  handleDelete(cl.name, cl.id);
                }
              }}
              aria-keyshortcuts="F2 Delete Backspace"
              aria-label={`${cl.name}。編集するには長押しまたはF2。削除するには左にスワイプ、またはDeleteキー`}
              className="flex h-10 min-w-0 flex-1 items-center gap-2 truncate px-1.5 text-left text-sm font-medium text-stone-700 transition-colors hover:text-stone-900"
            >
              <span className="truncate">{cl.name}</span>
              {cl.items.length > 0 && (
                <span className="ml-auto shrink-0 text-[11px] tabular-nums text-stone-400">
                  {checkedCount}/{cl.items.length}
                </span>
              )}
            </button>
          )}
        </motion.div>
      </div>
    );
  };

  return (
    <aside className="flex flex-col gap-3">
      {/* Section header */}
      <div className="flex items-center justify-between px-1">
        <h2 className="text-[11px] font-semibold uppercase tracking-widest text-stone-400">
          チェックリスト
        </h2>
        {checklists.length > 0 && (
          <span className="text-[11px] tabular-nums text-stone-400" aria-live="polite">
            {checkedItems}/{totalItems}
          </span>
        )}
      </div>

      {/* Empty state - no checklists */}
      {checklists.length === 0 && !showNewInput ? (
        <div className="rounded-xl border-2 border-dashed border-stone-200 p-6 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-stone-100">
            <svg
              width="18"
              height="18"
              viewBox="0 0 18 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-stone-400"
            >
              <path d="M9 1v16M1 9h16" />
            </svg>
          </div>
          <p className="mb-3 text-sm font-medium text-stone-500">チェックリストがありません</p>
          <button
            type="button"
            onClick={() => setShowNewInput(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-500 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-600 active:bg-blue-700"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <line x1="7" y1="2" x2="7" y2="12" />
              <line x1="2" y1="7" x2="12" y2="7" />
            </svg>
            最初のリストを作成
          </button>
        </div>
      ) : (
        <>
          {/* Checklist list */}
          {checklists.length > 0 ? (
            <div className="flex flex-col gap-0.5">
              <SidebarListPresentation
                checklists={checklists}
                showAll={showAll}
                setShowAll={setShowAll}
                renderChecklist={renderChecklist}
              />
            </div>
          ) : null}

          {/* New checklist input / button (fold-aware when checklists exist) */}
          {showNewInput ? (
            <div className="flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3 py-2 shadow-sm">
              <input
                ref={newInputRef}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleNewSubmit();
                  if (e.key === "Escape") handleCancelNew();
                }}
                onBlur={() => {
                  // The E2E case "adding a new checklist via sidebar" blurs this valid input before Create.
                  // The blank-name path stays in unit coverage; reassess if valid blur gains a visible effect.
                  /* v8 ignore else -- @preserve */
                  if (!newName.trim()) handleCancelNew();
                }}
                placeholder="リスト名を入力..."
                className="h-8 flex-1 text-sm outline-none placeholder:text-stone-400"
                aria-label="新しいリスト名"
              />
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={handleCancelNew}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-stone-500 transition-colors hover:bg-stone-100"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleNewSubmit}
                  disabled={!newName.trim()}
                  className="rounded-lg bg-blue-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-blue-600 active:bg-blue-700 disabled:opacity-40 disabled:hover:bg-blue-500"
                >
                  作成
                </button>
              </div>
            </div>
          ) : (
            <SidebarCreateEntry
              checklists={checklists}
              showAll={showAll}
              onCreate={handleShowNewInput}
            />
          )}
        </>
      )}
    </aside>
  );
}
