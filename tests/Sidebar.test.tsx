import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import Sidebar from "@/components/Sidebar";
import type { Checklist } from "@/lib/types";
import type { ActiveView } from "@/hooks/useChecklists";

const motionDragHandlers = vi.hoisted(() => ({
  onDragEnd: [] as Array<(event: unknown, info: { offset: { x: number } }) => void>,
  onDragStart: [] as Array<() => void>,
  onPointerDownCapture: [] as Array<() => void>,
  onClickCapture: [] as Array<
    (event: { detail: number; preventDefault: () => void; stopPropagation: () => void }) => void
  >,
}));

vi.mock("framer-motion", async () => {
  const React = await import("react");
  return {
    motion: {
      div: ({
        children,
        onDragEnd,
        onDragStart,
        onPointerDownCapture,
        onClickCapture,
        drag: _drag,
        dragDirectionLock: _lock,
        dragConstraints: _constraints,
        dragElastic: _elastic,
        dragSnapToOrigin: _snap,
        ...props
      }: Record<string, unknown>) => {
        if (typeof onDragEnd === "function") {
          motionDragHandlers.onDragEnd.push(
            onDragEnd as (event: unknown, info: { offset: { x: number } }) => void,
          );
        }
        if (typeof onDragStart === "function")
          motionDragHandlers.onDragStart.push(onDragStart as () => void);
        if (typeof onPointerDownCapture === "function")
          motionDragHandlers.onPointerDownCapture.push(onPointerDownCapture as () => void);
        if (typeof onClickCapture === "function")
          motionDragHandlers.onClickCapture.push(onClickCapture as never);
        return React.createElement("div", props, children as React.ReactNode);
      },
    },
  };
});

const mockLists: Checklist[] = [
  {
    id: "cl-1",
    name: "Work",
    items: [
      { id: "i-1", label: "Laptop", checked: true },
      { id: "i-2", label: "Phone", checked: false },
    ],
  },
  {
    id: "cl-2",
    name: "Travel",
    items: [],
  },
];

function renderSidebar(overrides?: {
  checklists?: Checklist[];
  activeView?: ActiveView;
  onSelect?: () => void;
  onAdd?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onReorder?: () => void;
}) {
  const props = {
    checklists: overrides?.checklists ?? mockLists,
    activeView: overrides?.activeView ?? { type: "all" },
    onSelect: overrides?.onSelect ?? vi.fn(),
    onAdd: overrides?.onAdd ?? vi.fn(),
    onRename: overrides?.onRename ?? vi.fn(),
    onDelete: overrides?.onDelete ?? vi.fn(),
    onReorder: overrides?.onReorder ?? vi.fn(),
  };
  return { ...render(<Sidebar {...props} />), props };
}

describe("Sidebar", () => {
  beforeEach(() => {
    // Restore confirm if mocked
    vi.restoreAllMocks();
    motionDragHandlers.onDragEnd = [];
    motionDragHandlers.onDragStart = [];
    motionDragHandlers.onPointerDownCapture = [];
    motionDragHandlers.onClickCapture = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("empty state", () => {
    it('shows "最初のリストを作成" button when no checklists', () => {
      renderSidebar({ checklists: [] });
      expect(screen.getByText("最初のリストを作成")).toBeInTheDocument();
      expect(screen.getByText("チェックリストがありません")).toBeInTheDocument();
    });

    it("triggers new list creation from empty state", () => {
      const onAdd = vi.fn();
      renderSidebar({ checklists: [], onAdd });

      // Click the "最初のリストを作成" button
      fireEvent.click(screen.getByText("最初のリストを作成"));
      expect(screen.getByPlaceholderText("リスト名を入力...")).toBeInTheDocument();
    });
  });

  describe("with checklists", () => {
    it("renders all checklist names", () => {
      renderSidebar();
      expect(screen.getByText("Work")).toBeInTheDocument();
      expect(screen.getByText("Travel")).toBeInTheDocument();
    });

    it("highlights the active list", () => {
      renderSidebar({ activeView: { type: "list", checklistId: "cl-1" } });
      const workBtn = screen.getByText("Work").closest("button")!;
      expect(workBtn.className).toContain("font-medium");
    });

    it("calls onSelect when a list is clicked", () => {
      const onSelect = vi.fn();
      renderSidebar({ onSelect });
      fireEvent.click(screen.getByText("Work"));
      expect(onSelect).toHaveBeenCalledWith("cl-1");
    });

    it("shows new list input when clicking 新規リスト", () => {
      renderSidebar();
      fireEvent.click(screen.getByText("新規リスト"));
      expect(screen.getByPlaceholderText("リスト名を入力...")).toBeInTheDocument();
    });

    it("calls onAdd when new list is submitted", () => {
      const onAdd = vi.fn();
      renderSidebar({ onAdd });

      fireEvent.click(screen.getByText("新規リスト"));
      const input = screen.getByPlaceholderText("リスト名を入力...");
      fireEvent.change(input, { target: { value: "My New List" } });
      fireEvent.click(screen.getByText("作成"));

      expect(onAdd).toHaveBeenCalledWith("My New List");
    });

    it("trims whitespace from a new list name", () => {
      const onAdd = vi.fn();
      renderSidebar({ onAdd });

      fireEvent.click(screen.getByText("新規リスト"));
      fireEvent.change(screen.getByPlaceholderText("リスト名を入力..."), {
        target: { value: "  My List  " },
      });
      fireEvent.click(screen.getByText("作成"));

      expect(onAdd).toHaveBeenCalledWith("My List");
    });

    it("creates a list when Enter is pressed", () => {
      const onAdd = vi.fn();
      renderSidebar({ onAdd });

      fireEvent.click(screen.getByText("新規リスト"));
      const input = screen.getByPlaceholderText("リスト名を入力...");
      fireEvent.change(input, { target: { value: "Packing" } });
      fireEvent.keyDown(input, { key: "Enter" });

      expect(onAdd).toHaveBeenCalledWith("Packing");
      expect(screen.queryByPlaceholderText("リスト名を入力...")).not.toBeInTheDocument();
    });

    it("does not create an empty list when Enter is pressed", () => {
      const onAdd = vi.fn();
      renderSidebar({ onAdd });

      fireEvent.click(screen.getByText("新規リスト"));
      const input = screen.getByPlaceholderText("リスト名を入力...");
      fireEvent.keyDown(input, { key: "Enter" });

      expect(onAdd).not.toHaveBeenCalled();
      expect(input).toBeInTheDocument();
    });

    it("discards a new list draft when Escape is pressed", () => {
      const onAdd = vi.fn();
      renderSidebar({ onAdd });

      fireEvent.click(screen.getByText("新規リスト"));
      const input = screen.getByPlaceholderText("リスト名を入力...");
      fireEvent.change(input, { target: { value: "Unfinished" } });
      fireEvent.keyDown(input, { key: "Escape" });

      expect(onAdd).not.toHaveBeenCalled();
      expect(screen.queryByPlaceholderText("リスト名を入力...")).not.toBeInTheDocument();
    });

    it("closes the empty new list form on blur without adding a list", () => {
      const onAdd = vi.fn();
      renderSidebar({ onAdd });

      fireEvent.click(screen.getByText("新規リスト"));
      fireEvent.blur(screen.getByPlaceholderText("リスト名を入力..."));

      expect(screen.queryByPlaceholderText("リスト名を入力...")).not.toBeInTheDocument();
      expect(onAdd).not.toHaveBeenCalled();
    });

    it("cancels new list creation", () => {
      renderSidebar();
      fireEvent.click(screen.getByText("新規リスト"));
      fireEvent.click(screen.getByText("キャンセル"));
      expect(screen.queryByPlaceholderText("リスト名を入力...")).not.toBeInTheDocument();
    });
  });

  describe("rename", () => {
    it("starts editing after a 600ms pointer hold", () => {
      vi.useFakeTimers();
      renderSidebar();
      const button = screen.getByRole("button", { name: /Work.*長押し/ });
      act(() =>
        fireEvent.pointerDown(button, {
          button: 0,
          clientX: 20,
          clientY: 20,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
        }),
      );
      act(() => vi.advanceTimersByTime(599));
      expect(screen.queryByLabelText("リスト名を編集")).not.toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByLabelText("リスト名を編集")).toHaveValue("Work");
    });

    it("supports F2 and keeps right clicks from starting rename", () => {
      renderSidebar();
      const button = screen.getByRole("button", { name: /Work.*F2/ });
      fireEvent.pointerDown(button, { button: 2, clientX: 20, clientY: 20 });
      fireEvent.keyDown(button, { key: "F2" });
      expect(screen.getByLabelText("リスト名を編集")).toHaveValue("Work");
    });

    it("cancels long press on movement, release, cancellation, or leaving the row", () => {
      vi.useFakeTimers();
      renderSidebar();
      const button = screen.getByRole("button", { name: /Work.*長押し/ });
      fireEvent.pointerMove(button, { clientX: 31, clientY: 20 });
      for (const [eventName, payload] of [
        ["pointerMove", { clientX: 31, clientY: 20 }],
        ["pointerUp", {}],
        ["pointerCancel", {}],
        ["pointerLeave", {}],
      ] as const) {
        fireEvent.pointerDown(button, { button: 0, clientX: 20, clientY: 20 });
        fireEvent[eventName](button, payload);
        act(() => vi.advanceTimersByTime(600));
      }
      expect(screen.queryByLabelText("リスト名を編集")).not.toBeInTheDocument();
    });

    it("keeps the timer running for pointer movement within the tolerance", () => {
      vi.useFakeTimers();
      renderSidebar();
      const button = screen.getByRole("button", { name: /Work.*長押し/ });
      fireEvent.pointerDown(button, { button: 0, clientX: 20, clientY: 20 });
      fireEvent.pointerMove(button, { clientX: 30, clientY: 20 });
      act(() => vi.advanceTimersByTime(600));
      expect(screen.getByLabelText("リスト名を編集")).toHaveValue("Work");
    });

    it("does not start another rename timer while editing and handles context menus", () => {
      vi.useFakeTimers();
      renderSidebar();
      const button = screen.getByRole("button", { name: /Work.*長押し/ });
      const contextMenu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      button.dispatchEvent(contextMenu);
      expect(contextMenu.defaultPrevented).toBe(true);
      fireEvent.keyDown(button, { key: "F2" });
      const input = screen.getByLabelText("リスト名を編集");
      fireEvent.pointerDown(input, { button: 0, clientX: 20, clientY: 20 });
      const editingContextMenu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      input.dispatchEvent(editingContextMenu);
      expect(editingContextMenu.defaultPrevented).toBe(false);
      expect(screen.getByLabelText("リスト名を編集")).toBeInTheDocument();
    });

    it("clears a pending long press when the sidebar unmounts", () => {
      vi.useFakeTimers();
      const { unmount } = renderSidebar();
      const button = screen.getByRole("button", { name: /Work.*長押し/ });
      fireEvent.pointerDown(button, { button: 0, clientX: 20, clientY: 20 });
      unmount();
      vi.advanceTimersByTime(600);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("allows renaming a list", () => {
      const onRename = vi.fn();
      renderSidebar({ onRename });

      fireEvent.keyDown(screen.getByRole("button", { name: /Work.*F2/ }), { key: "F2" });

      const input = screen.getByLabelText("リスト名を編集");
      fireEvent.change(input, { target: { value: "Office" } });
      fireEvent.keyDown(input, { key: "Enter" });

      expect(onRename).toHaveBeenCalledWith("cl-1", "Office");
    });

    it("notifies the parent of a nonempty rename when the input loses focus", () => {
      const onRename = vi.fn();
      renderSidebar({ onRename });

      fireEvent.keyDown(screen.getByRole("button", { name: /Work.*F2/ }), { key: "F2" });
      const input = screen.getByLabelText("リスト名を編集");
      fireEvent.change(input, { target: { value: "Office" } });
      fireEvent.blur(input);

      expect(onRename).toHaveBeenCalledWith("cl-1", "Office");
    });

    it("cancels rename on Escape", () => {
      const onRename = vi.fn();
      renderSidebar({ onRename });

      fireEvent.keyDown(screen.getByRole("button", { name: /Work.*F2/ }), { key: "F2" });

      const input = screen.getByLabelText("リスト名を編集");
      fireEvent.keyDown(input, { key: "Escape" });

      expect(onRename).not.toHaveBeenCalled();
    });

    it("trims whitespace from the renamed list name", () => {
      const onRename = vi.fn();
      renderSidebar({ onRename });

      fireEvent.keyDown(screen.getByRole("button", { name: /Work.*F2/ }), { key: "F2" });
      const input = screen.getByLabelText("リスト名を編集");
      fireEvent.change(input, { target: { value: "  Office  " } });
      fireEvent.keyDown(input, { key: "Enter" });

      expect(onRename).toHaveBeenCalledWith("cl-1", "Office");
    });

    it("keeps the existing name when an empty rename is submitted", () => {
      const onRename = vi.fn();
      renderSidebar({ onRename });

      fireEvent.keyDown(screen.getByRole("button", { name: /Work.*F2/ }), { key: "F2" });
      const input = screen.getByLabelText("リスト名を編集");
      fireEvent.change(input, { target: { value: "   " } });
      fireEvent.keyDown(input, { key: "Enter" });

      expect(onRename).not.toHaveBeenCalled();
      expect(screen.getByText("Work")).toBeInTheDocument();
    });
  });

  describe("delete", () => {
    it("suppresses a click after a drag, then allows the next pointer click", () => {
      const onSelect = vi.fn();
      renderSidebar({ onSelect });
      const clickEvent = { detail: 1, preventDefault: vi.fn(), stopPropagation: vi.fn() };

      motionDragHandlers.onDragStart[0]();
      motionDragHandlers.onClickCapture[0](clickEvent);
      expect(clickEvent.preventDefault).toHaveBeenCalled();
      expect(onSelect).not.toHaveBeenCalled();

      motionDragHandlers.onPointerDownCapture[0]();
      const nextClick = { detail: 1, preventDefault: vi.fn(), stopPropagation: vi.fn() };
      motionDragHandlers.onClickCapture[0](nextClick);
      expect(nextClick.preventDefault).not.toHaveBeenCalled();
      expect(onSelect).not.toHaveBeenCalled();
      const keyboardClick = { detail: 0, preventDefault: vi.fn(), stopPropagation: vi.fn() };
      motionDragHandlers.onClickCapture[0](keyboardClick);
      expect(keyboardClick.preventDefault).not.toHaveBeenCalled();
    });

    it("allows keyboard generated clicks and ignores unrelated keys", () => {
      const onSelect = vi.fn();
      const confirm = vi.fn(() => true);
      vi.stubGlobal("confirm", confirm);
      renderSidebar({ onSelect });
      const button = screen.getByRole("button", { name: /Work.*左にスワイプ/ });
      fireEvent.keyDown(button, { key: "Enter" });
      fireEvent.keyDown(button, { key: "x" });
      expect(onSelect).not.toHaveBeenCalled();
      expect(confirm).not.toHaveBeenCalled();
    });
    it("deletes after a long left swipe", () => {
      const onDelete = vi.fn();
      vi.stubGlobal(
        "confirm",
        vi.fn(() => true),
      );
      renderSidebar({ onDelete });

      motionDragHandlers.onDragEnd[0]({}, { offset: { x: -121 } });

      expect(window.confirm).toHaveBeenCalledWith("「Work」を削除しますか？");
      expect(onDelete).toHaveBeenCalledWith("cl-1");
    });

    it("keeps the checklist after a short swipe", () => {
      const onDelete = vi.fn();
      const confirm = vi.fn(() => false);
      vi.stubGlobal("confirm", confirm);
      renderSidebar({ onDelete });

      motionDragHandlers.onDragEnd[0]({}, { offset: { x: -120 } });

      expect(confirm).not.toHaveBeenCalled();
      expect(onDelete).not.toHaveBeenCalled();
    });

    it("calls onDelete after confirm", () => {
      const onDelete = vi.fn();
      vi.stubGlobal(
        "confirm",
        vi.fn(() => true),
      );
      renderSidebar({ onDelete });

      const checklistButton = screen.getByRole("button", { name: /Work.*左にスワイプ/ });
      fireEvent.keyDown(checklistButton, { key: "Delete" });

      expect(window.confirm).toHaveBeenCalledWith("「Work」を削除しますか？");
      expect(onDelete).toHaveBeenCalledWith("cl-1");
    });

    it("does not call onDelete when confirm is cancelled", () => {
      const onDelete = vi.fn();
      vi.stubGlobal(
        "confirm",
        vi.fn(() => false),
      );
      renderSidebar({ onDelete });

      const checklistButton = screen.getByRole("button", { name: /Work.*左にスワイプ/ });
      fireEvent.keyDown(checklistButton, { key: "Backspace" });

      expect(onDelete).not.toHaveBeenCalled();
    });
  });
});
