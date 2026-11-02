'use client';

import React, { useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';
import DailyReviewPanel from './DailyReviewPanel';

interface FullScreenReviewProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialDate: Date;
}

export default function FullScreenReview({
  open,
  onOpenChange,
  initialDate,
}: FullScreenReviewProps) {
  const [selectedDate, setSelectedDate] = useState<Date>(initialDate);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="lg:min-w-4xl md:min-w-3xl max-w-4xl w-full h-[100dvh] md:h-[90vh] flex flex-col p-0 overflow-hidden shadow-2xl rounded-none md:rounded-3xl bg-background border-0 md:border">
        <DailyReviewPanel
          date={selectedDate}
          onDateChange={setSelectedDate}
          TitleComponent={DialogTitle}
          headerActions={
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onOpenChange(false)}
              className="rounded-full text-muted-foreground hover:bg-muted"
            >
              <X className="h-5 w-5" />
            </Button>
          }
        />
      </DialogContent>
    </Dialog>
  );
}
