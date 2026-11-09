import { create } from 'zustand';

export type FilterType = 'all' | 'today' | 'last1w' | 'overdue' | 'dateRange';

interface DateRange {
  from: string;
  to: string;
}

interface WorkspaceState {
  activeSpaceId: number | null;
  /** An earlier day/week/month being viewed; null = the current one */
  viewedPageId: number | null;
  activeFilter: FilterType;
  dateRange: DateRange | undefined;
  focusedTextBoxId: number | null;
  draggingTextBox: { id: number; spaceId: number } | null;
  fullscreenTextBoxId: number | null;
  // Actions
  setActiveSpace: (id: number | null) => void;
  setViewedPage: (id: number | null) => void;
  setFilter: (filter: FilterType, dateRange?: DateRange) => void;
  setFocusedTextBox: (id: number | null) => void;
  setDraggingTextBox: (data: { id: number; spaceId: number } | null) => void;
  setFullscreenTextBox: (id: number | null) => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  activeSpaceId: null,
  viewedPageId: null,
  activeFilter: 'all',
  dateRange: undefined,
  focusedTextBoxId: null,
  draggingTextBox: null,
  fullscreenTextBoxId: null,

  setActiveSpace: (id) => set({ activeSpaceId: id, viewedPageId: null }),
  setViewedPage: (id) => set({ viewedPageId: id }),
  setFilter: (filter, dateRange) => set({ activeFilter: filter, dateRange }),
  setFocusedTextBox: (id) => set({ focusedTextBoxId: id }),
  setDraggingTextBox: (data) => set({ draggingTextBox: data }),
  setFullscreenTextBox: (id) => set({ fullscreenTextBoxId: id }),
}));
