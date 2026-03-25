import { useEffect } from 'react';

interface UseEditorShortcutsOptions {
  enabled: boolean;
  hasSelection: boolean;
  isTyping: (target: EventTarget | null) => boolean;
  onShortcutUsed: () => void;
  onSelectPrevious: () => void;
  onSelectNext: () => void;
  onExpandSelected: () => void;
  onCollapseOrDeselect: () => void;
  onEditSelected: () => void;
  onDeleteSelected: () => void;
  onInsertAfterSelected: () => void;
  onMoveSelectedUp: () => void;
  onMoveSelectedDown: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenExport: () => void;
  onOpenRegenerate: () => void;
  onFocusTitle: () => void;
  onOpenHelp: () => void;
}

export function useEditorShortcuts({
  enabled,
  hasSelection,
  isTyping,
  onShortcutUsed,
  onSelectPrevious,
  onSelectNext,
  onExpandSelected,
  onCollapseOrDeselect,
  onEditSelected,
  onDeleteSelected,
  onInsertAfterSelected,
  onMoveSelectedUp,
  onMoveSelectedDown,
  onUndo,
  onRedo,
  onOpenExport,
  onOpenRegenerate,
  onFocusTitle,
  onOpenHelp,
}: UseEditorShortcutsOptions): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      const key = event.key;
      const meta = event.metaKey || event.ctrlKey;
      const typing = isTyping(event.target);

      if (!enabled) {
        return;
      }

      if (typing) {
        return;
      }

      if (meta && key.toLowerCase() === 'e' && !event.altKey) {
        event.preventDefault();
        onShortcutUsed();
        onOpenExport();
        return;
      }

      if (meta && key.toLowerCase() === 'r' && !event.altKey) {
        event.preventDefault();
        onShortcutUsed();
        onOpenRegenerate();
        return;
      }

      if (meta && key.toLowerCase() === 'z' && !event.altKey) {
        event.preventDefault();
        onShortcutUsed();

        if (event.shiftKey) {
          onRedo();
        } else {
          onUndo();
        }

        return;
      }

      if (key === '?') {
        event.preventDefault();
        onShortcutUsed();
        onOpenHelp();
        return;
      }

      if (key === '/') {
        event.preventDefault();
        onShortcutUsed();
        onFocusTitle();
        return;
      }

      if (key === 'Escape') {
        event.preventDefault();
        onShortcutUsed();
        onCollapseOrDeselect();
        return;
      }

      if (key === 'ArrowUp') {
        event.preventDefault();
        onShortcutUsed();

        if (event.shiftKey) {
          onMoveSelectedUp();
        } else {
          onSelectPrevious();
        }

        return;
      }

      if (key === 'ArrowDown') {
        event.preventDefault();
        onShortcutUsed();

        if (event.shiftKey) {
          onMoveSelectedDown();
        } else {
          onSelectNext();
        }

        return;
      }

      if (!hasSelection) {
        return;
      }

      if (key === 'Enter') {
        event.preventDefault();
        onShortcutUsed();
        onExpandSelected();
        return;
      }

      if (key.toLowerCase() === 'e') {
        event.preventDefault();
        onShortcutUsed();
        onEditSelected();
        return;
      }

      if (key.toLowerCase() === 'd') {
        event.preventDefault();
        onShortcutUsed();
        onDeleteSelected();
        return;
      }

      if (key.toLowerCase() === 'n') {
        event.preventDefault();
        onShortcutUsed();
        onInsertAfterSelected();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    enabled,
    hasSelection,
    isTyping,
    onCollapseOrDeselect,
    onDeleteSelected,
    onEditSelected,
    onExpandSelected,
    onFocusTitle,
    onInsertAfterSelected,
    onMoveSelectedDown,
    onMoveSelectedUp,
    onOpenExport,
    onOpenHelp,
    onOpenRegenerate,
    onRedo,
    onSelectNext,
    onSelectPrevious,
    onShortcutUsed,
    onUndo,
  ]);
}
