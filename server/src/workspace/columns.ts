import { ApiError } from '../utils/ApiError.js';

export interface KanbanColumn {
  id: string;
  name: string;
}

export const DEFAULT_COLUMNS: KanbanColumn[] = [
  { id: 'todo', name: 'To do' },
  { id: 'doing', name: 'In progress' },
  { id: 'done', name: 'Done' },
];

export const MIN_COLUMNS = 2;
export const MAX_COLUMNS = 10;

export const columnsOf = (space: { kanbanColumns: unknown }): KanbanColumn[] =>
  Array.isArray(space.kanbanColumns) && space.kanbanColumns.length > 0
    ? (space.kanbanColumns as KanbanColumn[])
    : DEFAULT_COLUMNS;

/** Cards in the last column are finished: they don't carry over to the next page */
export const doneColumnId = (columns: KanbanColumn[]): string => columns[columns.length - 1].id;

export function parseColumns(value: unknown): KanbanColumn[] {
  if (!Array.isArray(value) || value.length < MIN_COLUMNS || value.length > MAX_COLUMNS) {
    throw new ApiError(400, `A board needs ${MIN_COLUMNS} to ${MAX_COLUMNS} columns`);
  }
  const columns = value.map((c) => {
    const id = typeof c?.id === 'string' ? c.id : '';
    const name = typeof c?.name === 'string' ? c.name.trim().slice(0, 40) : '';
    if (!/^[\w-]{1,40}$/.test(id)) throw new ApiError(400, 'Invalid column id');
    if (!name) throw new ApiError(400, 'Every column needs a name');
    return { id, name };
  });
  if (new Set(columns.map((c) => c.id)).size !== columns.length) {
    throw new ApiError(400, 'Column ids must be unique');
  }
  return columns;
}
