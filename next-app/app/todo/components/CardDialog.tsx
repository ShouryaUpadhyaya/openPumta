'use client';

import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Trash } from 'lucide-react';
import type { KanbanCard, KanbanColumn } from '@/types/space';

const LABEL_CLASS = 'text-xs font-semibold text-muted-foreground uppercase tracking-wider';

export function CardDialog({
  card,
  columns,
  onClose,
  onSave,
  onDelete,
}: {
  card: KanbanCard;
  columns: KanbanColumn[];
  onClose: () => void;
  onSave: (values: { title: string; description: string; columnId: string }) => void;
  onDelete: () => void;
}) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const [columnId, setColumnId] = useState(card.columnId);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Edit card</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) onSave({ title: title.trim(), description, columnId });
          }}
        >
          <div className="flex flex-col gap-2">
            <label htmlFor="card-title" className={LABEL_CLASS}>
              Title
            </label>
            <Input
              id="card-title"
              value={title}
              maxLength={500}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="card-description" className={LABEL_CLASS}>
              Description
            </label>
            <Textarea
              id="card-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="min-h-28 max-h-[40dvh]"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="card-column" className={LABEL_CLASS}>
              Column
            </label>
            <Select value={columnId} onValueChange={setColumnId}>
              <SelectTrigger id="card-column" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {columns.map((column) => (
                  <SelectItem key={column.id} value={column.id}>
                    {column.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="flex-row justify-between sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={onDelete}
            >
              <Trash className="mr-1 h-4 w-4" />
              Delete
            </Button>
            <Button type="submit" disabled={!title.trim()}>
              Save card
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
