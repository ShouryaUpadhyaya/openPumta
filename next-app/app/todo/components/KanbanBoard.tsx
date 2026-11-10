'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  closestCorners,
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlignLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ConfirmDeleteDialog } from '@/components/ui/confirm-delete-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useCardMutations, useKanbanCards } from '@/hooks/useKanbanCards';
import { useUpdateColumns } from '@/hooks/useSpaces';
import type { KanbanCard, KanbanColumn, Space } from '@/types/space';
import { CardDialog } from './CardDialog';

const MIN_COLUMNS = 2;
const MAX_COLUMNS = 10;

type CardsByColumn = Record<string, KanbanCard[]>;

const groupByColumn = (columns: KanbanColumn[], cards: KanbanCard[]): CardsByColumn => {
  const groups: CardsByColumn = Object.fromEntries(columns.map((c) => [c.id, []]));
  for (const card of [...cards].sort((a, b) => a.order - b.order || a.id - b.id)) {
    (groups[card.columnId] ?? groups[columns[0].id])?.push(card);
  }
  return groups;
};

const columnOf = (groups: CardsByColumn, cardId: number) =>
  Object.keys(groups).find((id) => groups[id].some((c) => c.id === cardId));

export default function KanbanBoard({ space, pageId }: { space: Space; pageId: number | null }) {
  const columns = useMemo(() => space.kanbanColumns ?? [], [space.kanbanColumns]);
  const { data: cards, isLoading } = useKanbanCards(space.id, pageId);
  const { create, update, move, remove } = useCardMutations(space.id, pageId);
  const updateColumns = useUpdateColumns();

  const saved = useMemo(() => groupByColumn(columns, cards ?? []), [columns, cards]);
  // While a card is dragged it is shown in the column it hovers, before anything is saved
  const [dragged, setDragged] = useState<{ card: KanbanCard; groups: CardsByColumn } | null>(null);
  const groups = dragged?.groups ?? saved;

  const [openCardId, setOpenCardId] = useState<number | null>(null);
  const openCard = cards?.find((c) => c.id === openCardId) ?? null;
  const [columnToDelete, setColumnToDelete] = useState<KanbanColumn | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Hold to pick a card up, so a swipe still scrolls the board
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const targetColumn = (current: CardsByColumn, overId: string | number) =>
    typeof overId === 'string' ? overId : columnOf(current, overId);

  const handleDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !dragged) return;
    const from = columnOf(dragged.groups, active.id as number);
    const to = targetColumn(dragged.groups, over.id);
    if (!from || !to || from === to) return;

    const target = dragged.groups[to];
    const overIndex = target.findIndex((c) => c.id === over.id);
    const at = overIndex === -1 ? target.length : overIndex;
    setDragged({
      card: dragged.card,
      groups: {
        ...dragged.groups,
        [from]: dragged.groups[from].filter((c) => c.id !== active.id),
        [to]: [...target.slice(0, at), dragged.card, ...target.slice(at)],
      },
    });
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const current = dragged;
    setDragged(null);
    if (!over || !current) return;
    const id = active.id as number;
    const columnId = columnOf(current.groups, id);
    if (!columnId) return;

    let list = current.groups[columnId];
    const oldIndex = list.findIndex((c) => c.id === id);
    const newIndex = list.findIndex((c) => c.id === over.id);
    if (newIndex !== -1) list = arrayMove(list, oldIndex, newIndex);

    const cardIds = list.map((c) => c.id);
    const before = saved[columnId]?.map((c) => c.id);
    if (before?.join() !== cardIds.join()) move.mutate({ id, columnId, cardIds });
  };

  const setColumns = (next: KanbanColumn[]) =>
    updateColumns.mutate({ id: space.id, columns: next });

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center h-full">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden custom-scrollbar bg-dot-pattern bg-size-[24px_24px]">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={({ active }) => {
          const card = cards?.find((c) => c.id === active.id);
          if (card) setDragged({ card, groups: saved });
        }}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDragged(null)}
      >
        <div className="flex h-full items-start gap-4 p-4 w-max min-w-full">
          {columns.map((column, i) => (
            <Column
              key={column.id}
              column={column}
              cards={groups[column.id] ?? []}
              isDone={i === columns.length - 1}
              canMoveLeft={i > 0}
              canMoveRight={i < columns.length - 1}
              canDelete={columns.length > MIN_COLUMNS}
              onRename={(name) =>
                setColumns(columns.map((c) => (c.id === column.id ? { ...c, name } : c)))
              }
              onShift={(by) => setColumns(arrayMove(columns, i, i + by))}
              onDelete={() => setColumnToDelete(column)}
              onOpenCard={setOpenCardId}
              onAddCard={(title) => create.mutate({ title, columnId: column.id })}
            />
          ))}
          {columns.length < MAX_COLUMNS && (
            <AddColumn
              onAdd={(name) =>
                // Before the last column, which is the one that means "done"
                setColumns([
                  ...columns.slice(0, -1),
                  { id: `col-${Date.now().toString(36)}`, name },
                  ...columns.slice(-1),
                ])
              }
            />
          )}
        </div>

        <DragOverlay>
          {dragged && (
            <div className={cn(CARD_CLASS, 'border-primary/60 shadow-xl shadow-primary/20')}>
              <CardBody card={dragged.card} isDone={false} />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {openCard && (
        <CardDialog
          key={openCard.id}
          card={openCard}
          columns={columns}
          onClose={() => setOpenCardId(null)}
          onSave={({ title, description, columnId }) => {
            if (title !== openCard.title || description !== openCard.description) {
              update.mutate({ id: openCard.id, title, description });
            }
            if (columnId !== openCard.columnId) {
              const cardIds = [...(saved[columnId] ?? []).map((c) => c.id), openCard.id];
              move.mutate({ id: openCard.id, columnId, cardIds });
            }
            setOpenCardId(null);
          }}
          onDelete={() => {
            remove.mutate(openCard.id);
            setOpenCardId(null);
          }}
        />
      )}

      <ConfirmDeleteDialog
        open={!!columnToDelete}
        onCancel={() => setColumnToDelete(null)}
        title={`Delete "${columnToDelete?.name}"?`}
        description={`Its cards move to "${
          columns.find((c) => c.id !== columnToDelete?.id)?.name
        }", on earlier pages too.`}
        onConfirm={() => {
          setColumns(columns.filter((c) => c.id !== columnToDelete?.id));
          setColumnToDelete(null);
        }}
      />
    </div>
  );
}

// ── Column ─────────────────────────────────────────────────────────────────────

function Column({
  column,
  cards,
  isDone,
  canMoveLeft,
  canMoveRight,
  canDelete,
  onRename,
  onShift,
  onDelete,
  onOpenCard,
  onAddCard,
}: {
  column: KanbanColumn;
  cards: KanbanCard[];
  isDone: boolean;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  canDelete: boolean;
  onRename: (name: string) => void;
  onShift: (by: -1 | 1) => void;
  onDelete: () => void;
  onOpenCard: (id: number) => void;
  onAddCard: (title: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const [isRenaming, setIsRenaming] = useState(false);
  const renameOnClose = useRef(false);

  return (
    <section
      ref={setNodeRef}
      aria-label={column.name}
      className={cn(
        'flex max-h-full w-[min(80vw,20rem)] lg:w-68 shrink-0 flex-col rounded-xl border bg-card transition-colors',
        isOver ? 'border-primary/40' : 'border-border/50',
      )}
    >
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border/30 bg-muted/20 pl-3 pr-1 rounded-t-xl">
        {isRenaming ? (
          <Input
            autoFocus
            defaultValue={column.name}
            maxLength={40}
            aria-label="Column name"
            className="h-7 px-2"
            onFocus={(e) => e.target.select()}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (name && name !== column.name) onRename(name);
              setIsRenaming(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.currentTarget.value = column.name;
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
          />
        ) : (
          <>
            <h2 className="truncate text-sm font-semibold">{column.name}</h2>
            <span className="text-xs tabular-nums text-muted-foreground">{cards.length}</span>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="ml-auto h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
              aria-label={`Options for column ${column.name}`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-44"
            onCloseAutoFocus={(e) => {
              // The name input takes the focus, not the menu button
              if (!renameOnClose.current) return;
              renameOnClose.current = false;
              e.preventDefault();
              setIsRenaming(true);
            }}
          >
            <DropdownMenuItem
              onSelect={() => {
                renameOnClose.current = true;
              }}
            >
              <Pencil className="mr-2 h-4 w-4" />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!canMoveLeft} onSelect={() => onShift(-1)}>
              <ChevronLeft className="mr-2 h-4 w-4" />
              Move left
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!canMoveRight} onSelect={() => onShift(1)}>
              <ChevronRight className="mr-2 h-4 w-4" />
              Move right
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={!canDelete} onSelect={onDelete}>
              <Trash className="mr-2 h-4 w-4" />
              Delete column
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto custom-scrollbar p-2">
        <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          {cards.map((card) => (
            <SortableCard
              key={card.id}
              card={card}
              isDone={isDone}
              onOpen={() => onOpenCard(card.id)}
            />
          ))}
        </SortableContext>
        <AddCard onAdd={onAddCard} columnName={column.name} />
      </div>
    </section>
  );
}

function AddColumn({ onAdd }: { onAdd: (name: string) => void }) {
  const [isOpen, setIsOpen] = useState(false);

  if (!isOpen) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="h-10 shrink-0 gap-1.5 rounded-xl px-4 text-muted-foreground hover:text-foreground"
        onClick={() => setIsOpen(true)}
      >
        <Plus className="h-3.5 w-3.5" />
        Add column
      </Button>
    );
  }
  return (
    <Input
      autoFocus
      placeholder="Column name"
      aria-label="New column name"
      maxLength={40}
      className="h-10 w-48 shrink-0"
      onBlur={(e) => {
        const name = e.target.value.trim();
        if (name) onAdd(name);
        setIsOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.value = '';
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
    />
  );
}

// ── Cards ──────────────────────────────────────────────────────────────────────

const CARD_CLASS =
  'w-full rounded-lg border bg-background px-3 py-2 text-left text-sm select-none cursor-grab active:cursor-grabbing';

function CardBody({ card, isDone }: { card: KanbanCard; isDone: boolean }) {
  return (
    <>
      <span className={cn('block break-words', isDone && 'text-muted-foreground line-through')}>
        {card.title}
      </span>
      {card.description && (
        <AlignLeft
          className="mt-1.5 h-3 w-3 text-muted-foreground"
          aria-label="Has a description"
        />
      )}
    </>
  );
}

function SortableCard({
  card,
  isDone,
  onOpen,
}: {
  card: KanbanCard;
  isDone: boolean;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onClick={onOpen}
      onKeyDown={(e) => {
        // Space picks the card up (dnd-kit), Enter opens it
        if (e.key === 'Enter' && !isDragging) onOpen();
        else listeners?.onKeyDown?.(e);
      }}
      className={cn(
        CARD_CLASS,
        'shrink-0 border-border/50 transition-colors hover:border-border focus-visible:outline-none focus-visible:border-primary/60',
        isDragging && 'opacity-30',
      )}
    >
      <CardBody card={card} isDone={isDone} />
    </div>
  );
}

function AddCard({ onAdd, columnName }: { onAdd: (title: string) => void; columnName: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState('');

  const add = () => {
    if (title.trim()) onAdd(title.trim());
    setTitle('');
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label={`Add card to ${columnName}`}
        className="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
      >
        <Plus className="h-3.5 w-3.5" />
        Add card
      </button>
    );
  }
  return (
    <Textarea
      autoFocus
      rows={1}
      value={title}
      maxLength={500}
      placeholder="What needs doing?"
      aria-label={`New card in ${columnName}`}
      className="min-h-0 shrink-0 resize-none rounded-lg px-3 py-2 text-sm"
      onChange={(e) => setTitle(e.target.value)}
      onBlur={() => {
        add();
        setIsOpen(false);
      }}
      onKeyDown={(e) => {
        // Enter adds the card and stays open for the next one
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          add();
        }
        if (e.key === 'Escape') {
          setTitle('');
          setIsOpen(false);
        }
      }}
    />
  );
}
