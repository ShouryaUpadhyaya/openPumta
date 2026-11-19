# Todo Page (Workspace) Implementation Details

The "Todo" page (located at `/app/todo`) has been entirely redesigned from a simple Kanban-style board into a **freeform, infinite block-based canvas** (similar to Notion combined with a whiteboard).

This document details the architecture, state management, backend interactions, and components that power this feature.

## 1. Overview & Data Model

The Workspace feature revolves around two primary Prisma models:

1. **Space**: A container/workspace for a specific topic (e.g., "Daily Planner", "Coding"). Belongs directly to a `User`.
2. **TextBox**: A floating, resizable block of text living inside a Space.
   - **`layout`** (JSON): Stores `x`, `y`, `width`, and `height` properties for different viewports (`desktop`, `tablet`, `mobile`).
   - **`content`** (JSON): Stores an array of rich-text block objects managed natively by the BlockNote editor.

_Legacy models (`Column` and `Block`) were completely migrated and removed._

---

## 2. Backend API Routes

The backend uses Express and Prisma to handle CRUD operations.

- **`GET /api/spaces`**: Fetches all spaces for the authenticated user (settings only, not their contents).
- **`POST /api/spaces`**: Creates a new space.
- **`GET /api/spaces/:spaceId/textboxes`**: Fetches a space's text boxes, for one page with `?pageId=`.
- **`POST /api/spaces/:spaceId/textboxes`**: Spawns a new text box. Automatically assigns a default `layout` if none is provided.
- **`PATCH /api/spaces/:spaceId/textboxes/:id/layout`**: Updates the `x`, `y`, `width`, `height` coordinates when the user drags or resizes a box.
- **`PATCH /api/spaces/:spaceId/textboxes/:id/content`**: Updates the rich-text JSON content when the user types in the editor.
- **`DELETE /api/spaces/:spaceId/textboxes/:id`**: Removes a text box.

---

## 3. Frontend State Management

### **Zustand Store (`useWorkspaceStore`)**

Global UI state is intentionally kept minimal. Zustand only tracks:

- `activeSpaceId`: The currently selected Space tab.
- `focusedTextBoxId`: (Optional) Currently focused box ID.

### **React Query Hooks (`useSpaces`, `useTextBoxes`)**

All asynchronous data fetching and mutations are handled via `@tanstack/react-query`:

- Fetched data is cached globally.
- On mutations (like dragging a box), queries are automatically invalidated to seamlessly keep the UI in sync without manual refetching.

---

## 4. Frontend Component Architecture

### `app/todo/page.tsx`

The main entry point.

- Wraps the page in a `<Suspense>` boundary.
- Renders `WorkspaceInner`, which checks if the user has spaces. If none exist, it displays an onboarding UI to create their first space (e.g., "Daily Planner").
- Renders the Top Bar (`SpaceNav`) and the `WorkspaceCanvas`.

### `SpaceNav`

Renders the tabs at the top. Allows users to switch between their spaces and create new ones. Updating a tab simply updates `activeSpaceId` in the Zustand store.

### `WorkspaceCanvas`

The main infinite background.

- Fetches all `textBoxes` for the current `activeSpaceId`.
- Renders a dot-pattern background.
- Iterates over the `textBoxes` and maps them to `TextBoxContainer` components.
- Provides a floating `+` FAB (Floating Action Button) at the bottom right to spawn new text boxes.

### `TextBoxContainer`

The wrapper responsible for the **Whiteboard/Drag-and-Drop** experience.

- Uses **`react-rnd`** to make the container draggable and resizable.
- Reads initial `x, y, width, height` from the box's `layout` JSON.
- **Dynamic Resizing**: Uses a `ResizeObserver` to monitor the internal content height of the BlockNote editor. If content exceeds the set bounds (e.g., when pasting large blocks of text), the container dynamically expands downwards (`minHeight={contentHeight}`) and automatically triggers an optimistic background layout save marking `positionSource` as `'auto_paste'`.
- On `onDragStop` and `onResizeStop`, it triggers the `useUpdateTextBoxLayout` mutation to save the exact coordinates back to PostgreSQL and updates `positionSource` to `'user'`.
- Provides a hoverable header containing a drag-handle (Grip icon), a Fullscreen toggle, and a Delete button.
- **Fullscreen Mode**: Selecting the fullscreen toggle forces the container to occupy `100vw` and `100vh` at coordinate `(0,0)`, locking `body` scrolling and giving the user a distraction-free writing environment. It smoothly transitions back when escaped.

### `BlockEditor`

The rich-text core.

- Powered by **`@blocknote/react`** (which runs on `ProseMirror` and `Tiptap`).
- Accepts `initialContent` directly from the database.
- Provides Notion-like slash menus (`/`) out of the box (Headings, Checklists, Bullet points).
- Uses a debounced `onChange` handler to push new document state up to the server via the `useUpdateTextBoxContent` mutation.
- The `theme` prop is locked to `"dark"` to match the global application aesthetic.

---

## 5. Pages: daily, weekly and monthly workspaces

A space with `refresh` set to `DAILY`, `WEEKLY` or `MONTHLY` keeps one **`SpacePage`** per period, the way habits and reviews keep one entry per day.

- **Which page is current** is worked out on the server from the user's `timezone` and `startOfDay` (`server/src/workspace/period.ts`). With a 05:00 start, 02:00 on Monday still belongs to last week. Weeks start on Monday.
- **Pages are created on first use** by `GET /api/spaces/:id/pages`, under a row lock, so two tabs can't create one twice and skipped days leave nothing behind.
- **`pageId` on `TextBox` and `KanbanCard`** says which page an item is on; `null` means the space doesn't refresh.
- **What a new page contains** (`newPageStart`): `TEMPLATE` copies `Space.template` (saved with "Save as template", checklists unticked), `CARRY_OVER` copies the last page's notes and its unfinished cards.
- **Changing the interval** keeps what is on screen: the current page is turned into the current page of the new interval. Earlier pages stay in the list, also after turning refreshing off.
- On the client, `useSpacePages` picks the page to show and refetches when the period ends (`nextRefreshAt`). `viewedPageId` in `useWorkspaceStore` is set only while an earlier page is open.

## 6. Kanban view

`Space.view` switches between `NOTES` and `KANBAN`; the content of the other view is kept.

- Columns are JSON on the space (`kanbanColumns`, `null` = To do / In progress / Done). **Cards in the last column count as done**: they are struck through and don't carry over.
- Deleting a column moves its cards to the first remaining one, on every page.
- `KanbanBoard` uses `@dnd-kit` with mouse, touch (hold 200 ms) and keyboard sensors. A drop sends the target column's full card order to `PATCH /cards/:id/move`.

| Method & path                                    | Purpose                                                       |
| ------------------------------------------------ | ------------------------------------------------------------- |
| `GET /api/spaces/:id/pages`                      | Pages, the current one (created if needed), next refresh time |
| `PUT /api/spaces/:id/template`                   | Save a page as the template: `{ pageId }`                     |
| `PUT /api/spaces/:id/columns`                    | Replace the board's columns: `{ columns: [{ id, name }] }`    |
| `GET` / `POST /api/spaces/:id/cards`             | List (`?pageId=`) / create `{ title, columnId, pageId }`      |
| `PATCH` / `DELETE /api/spaces/:id/cards/:cardId` | Edit title and description / delete                           |
| `PATCH /api/spaces/:id/cards/:cardId/move`       | `{ columnId, cardIds }`: the column's order after the move    |

---

## 7. Smart Layout & Auto-Arrangement

The workspace utilizes an advanced algorithmic layout system located in `lib/smartLayout.ts`.

### **The Dwindle Algorithm**

When a user spawns a new text box or hits the "Auto-arrange" FAB, the system recursively calculates optimal placements using a BSP (Binary Space Partitioning) algorithm heavily inspired by the "dwindle" layout found in tiling window managers (e.g. bspwm).

- **How it works**: The algorithm takes the available screen real-estate (`canvasW`, `canvasH`) and divides it in half. The first text box occupies one half, and the remaining space is halved again for the subsequent box. This recursion continues until all boxes are placed.
- **Obstacle Avoidance**: If the user has manually repositioned or resized a box (`positionSource === 'user'`), the algorithm treats that box as an obstacle and attempts to start the auto-layout grid _below_ the lowest user-positioned box.
- **Dynamic Canvas Allocation**: Because text boxes can vertically grow based on content (`auto_paste`), squeezing them strictly into the viewport height would cause overlaps. The `calculateAutoLayout` engine pre-calculates the absolute total required area (multiplying the actual `contentHeight` of each box). If the sum exceeds the user's viewport, the algorithm dynamically stretches `canvasH` infinitely downwards, ensuring no text boxes overlap during the arrange step.
- **Explicit Resets**: Clicking the Workspace's auto-arrange FAB forces a global reflow `handleReflowAutoBoxes(true)`. This bypasses the `user` constraints and globally resets all boxes into a clean, tiled masonry-style grid.

---

## 8. Key Libraries Used

| Library                                | Purpose                                                            |
| -------------------------------------- | ------------------------------------------------------------------ |
| `react-rnd`                            | Resizable and Draggable component wrapper for floating text boxes. |
| `@blocknote/react` & `@blocknote/core` | Notion-style rich text editor with blocks and slash commands.      |
| `zustand`                              | Lightweight global state for tracking active tabs.                 |
| `@tanstack/react-query`                | Server state, caching, and background synchronization.             |
| `lucide-react`                         | Beautiful SVGs for UI icons.                                       |
