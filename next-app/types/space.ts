/** How often a workspace starts a fresh page */
export type SpaceRefresh = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type SpaceView = 'NOTES' | 'KANBAN';
/** What a new page contains: the saved template, or the last page's notes and unfinished cards */
export type NewPageStart = 'TEMPLATE' | 'CARRY_OVER';

export interface KanbanColumn {
  id: string;
  name: string;
}

export interface Space {
  id: number;
  userId: number;
  name: string;
  icon: string | null;
  order: number;
  isArchived: boolean;
  deleted: boolean;
  refresh: SpaceRefresh;
  view: SpaceView;
  newPageStart: NewPageStart;
  /** In board order; cards in the last column count as done */
  kanbanColumns: KanbanColumn[];
  hasTemplate: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/** One day, week or month of a workspace that refreshes */
export interface SpacePage {
  id: number;
  refresh: SpaceRefresh;
  /** First day of the period, "YYYY-MM-DD" */
  periodStart: string;
  notes: number;
  cards: number;
  doneCards: number;
}

export interface SpacePages {
  /** null when the workspace doesn't refresh */
  currentPageId: number | null;
  nextRefreshAt: string | null;
  pages: SpacePage[];
}

export interface KanbanCard {
  id: number;
  spaceId: number;
  pageId: number | null;
  columnId: string;
  title: string;
  description: string;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface TextBoxLayout {
  desktop?: {
    x: number;
    y: number;
    width: number | string;
    height: number | string;
    positionSource?: 'auto' | 'user' | 'auto_paste';
  };
  tablet?: {
    x: number;
    y: number;
    width: number | string;
    height: number | string;
    positionSource?: 'auto' | 'user' | 'auto_paste';
  };
  mobile?: {
    x?: number;
    y?: number;
    width?: number | string;
    height?: number | string;
    order?: number;
  };
}

export interface TextBox {
  id: number;
  spaceId: number;
  pageId: number | null;
  /** BlockNote document */
  content: unknown[];
  layout: TextBoxLayout;
  deleted: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;

  // Relations
  space?: Space;
}
