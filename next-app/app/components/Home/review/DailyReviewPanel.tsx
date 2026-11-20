'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight, Star, Save, Trash2, GripVertical, Plus } from 'lucide-react';
import { getLocalIsoDate } from '@/lib/utils';
import { useDailyRatingByDate, useSaveReview, useUpdateReviewTemplate } from '@/hooks/useRatings';
import { useDebouncedField } from '@/hooks/useDebouncedField';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { DebouncedTextarea } from '../DailyRating/DebouncedTextarea';
import Habits from '../Habits';

// --- DEBOUNCED INPUT COMPONENT ---
function DebouncedInput({
  initialValue,
  onChange,
  placeholder,
  className,
}: {
  initialValue: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const field = useDebouncedField(initialValue, onChange);

  return <Input placeholder={placeholder} className={className} {...field} />;
}

type CustomQuestion = { id: string; question: string; answer: string };
type ReviewContent = { journal?: string; customQuestions?: CustomQuestion[] };
/** What is on screen, together with the day it belongs to. */
type Draft = { date: string; rating: number; journal: string; customQuestions: CustomQuestion[] };

const createQuestion = (): CustomQuestion => ({
  id: Math.random().toString(),
  question: 'New Question',
  answer: '',
});

const shiftDays = (date: Date, days: number) => {
  const nd = new Date(date);
  nd.setDate(nd.getDate() + days);
  return nd;
};

export interface DailyReviewPanelProps {
  date: Date;
  onDateChange: (date: Date) => void;
  /** Rendered at the right of the header, e.g. the dialog's close button. */
  headerActions?: React.ReactNode;
  /** Element for the title; the dialog passes DialogTitle so it stays accessible. */
  TitleComponent?: React.ElementType;
}

// The full review for one day: rating, journal, custom questions and habits.
// Shared by the fullscreen dialog on the dashboard and the /review page.
export default function DailyReviewPanel({
  date,
  onDateChange,
  headerActions,
  TitleComponent = 'h1',
}: DailyReviewPanelProps) {
  const selectedDateStr = getLocalIsoDate(date);
  const isToday = selectedDateStr === getLocalIsoDate(new Date());

  const { data, isFetching, isError, refetch } = useDailyRatingByDate(selectedDateStr);
  const saveReview = useSaveReview();
  const updateTemplate = useUpdateReviewTemplate();

  const [isHovering, setIsHovering] = useState<number>(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const [isTemplateEdited, setIsTemplateEdited] = useState(false);

  // Fill the form once per day, from fresh data: a cached copy may be older than the server's
  useEffect(() => {
    if (!data || isFetching || draftRef.current?.date === selectedDateStr) return;

    const content = data.rating?.content || data.template;
    const next: Draft = {
      date: selectedDateStr,
      rating: data.rating?.rating || 0,
      journal: '',
      customQuestions: [],
    };
    if (content && Array.isArray(content)) {
      // Legacy BlockNote format
      next.journal = 'Legacy review format detected. This review was written in the old editor.';
    } else if (content) {
      next.journal = (content as ReviewContent).journal || '';
      next.customQuestions = (content as ReviewContent).customQuestions || [];
    }

    draftRef.current = next;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(next);
    setIsTemplateEdited(false);
  }, [data, isFetching, selectedDateStr]);

  // Until this day is loaded the draft still holds the previous day, so don't show it
  const isReady = draft?.date === selectedDateStr;
  const rating = draft?.rating ?? 0;
  const journal = draft?.journal ?? '';
  const customQuestions = draft?.customQuestions ?? [];

  // The text fields already wait for a pause in typing, so every change is saved right away
  const updateDraft = (change: (current: Draft) => Partial<Draft>) => {
    const current = draftRef.current;
    if (!current || current.date !== selectedDateStr) return;
    const next = { ...current, ...change(current) };
    draftRef.current = next;
    setDraft(next);
    saveReview({
      rating: next.rating === 0 ? undefined : next.rating,
      date: next.date,
      content: { journal: next.journal, customQuestions: next.customQuestions },
    });
  };

  const handleSaveAsTemplate = () => {
    updateTemplate.mutate(
      {
        template: {
          journal: '',
          customQuestions: customQuestions.map((q) => ({ ...q, answer: '' })),
        },
      },
      {
        onSuccess: () => {
          toast.success('Saved as your daily review template!');
          setIsTemplateEdited(false);
        },
        onError: () => toast.error('Failed to save template'),
      },
    );
  };

  const addQuestion = () => {
    setIsTemplateEdited(true);
    updateDraft((d) => ({ customQuestions: [...d.customQuestions, createQuestion()] }));
  };

  const updateQuestion = (id: string, field: 'question' | 'answer', value: string) => {
    if (field === 'question') setIsTemplateEdited(true);
    updateDraft((d) => ({
      customQuestions: d.customQuestions.map((q) => (q.id === id ? { ...q, [field]: value } : q)),
    }));
  };

  const removeQuestion = (id: string) => {
    setIsTemplateEdited(true);
    updateDraft((d) => ({ customQuestions: d.customQuestions.filter((q) => q.id !== id) }));
  };

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="p-4 md:p-8 border-b shrink-0 flex flex-row items-center justify-between sticky top-0 bg-background/90 backdrop-blur-md z-10">
        <div className="flex items-center gap-1">
          <button
            onClick={() => onDateChange(shiftDays(date, -1))}
            className="p-1 hover:bg-muted rounded-full transition-colors"
            aria-label="Previous day"
          >
            <ChevronLeft className="h-5 w-5 text-muted-foreground" />
          </button>
          <TitleComponent className="text-xl md:text-2xl font-bold flex flex-col items-center tracking-tight text-foreground">
            <span className="hidden sm:inline">Daily Review</span>
            <span className="inline sm:hidden">Review</span>
            <span className="text-[10px] font-normal text-muted-foreground uppercase tracking-wider text-center">
              {isToday ? 'Today' : selectedDateStr}
            </span>
          </TitleComponent>
          <button
            onClick={() => onDateChange(shiftDays(date, 1))}
            disabled={isToday}
            className="p-1 hover:bg-muted rounded-full transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
            aria-label="Next day"
          >
            <ChevronRight className="h-5 w-5 text-muted-foreground" />
          </button>
        </div>

        <div className="flex items-center gap-1 md:gap-2">
          {isTemplateEdited && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleSaveAsTemplate}
              className="flex gap-1 md:gap-2 rounded-xl font-semibold px-2 md:px-3 text-[10px] md:text-sm h-8"
            >
              <Save className="h-3 w-3 md:h-4 md:w-4" />
              <span className="hidden sm:inline">Save Template</span>
              <span className="inline sm:hidden">Save</span>
            </Button>
          )}
          {headerActions}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 md:p-8 flex flex-col gap-8 md:gap-10 relative">
        {!isReady && isError && !isFetching ? (
          <div className="flex flex-col items-center justify-center gap-3 h-full text-sm text-muted-foreground">
            Could not load this review.
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Try again
            </Button>
          </div>
        ) : !isReady ? (
          <div className="flex items-center justify-center h-full">
            <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {/* Rating Section */}
            <div className="flex flex-col items-center justify-center gap-3 mb-2">
              <span className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                Main Rating
              </span>
              <div className="flex gap-1 md:gap-2" onMouseLeave={() => setIsHovering(0)}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    className="transition-transform hover:scale-110 focus:outline-none"
                    onMouseEnter={() => setIsHovering(star)}
                    onClick={() => updateDraft(() => ({ rating: star }))}
                    aria-label={`Rate ${star} out of 5`}
                  >
                    <Star
                      className={`h-8 w-8 md:h-10 md:w-10 ${
                        isHovering >= star || (!isHovering && rating >= star)
                          ? 'fill-yellow-400 text-yellow-400'
                          : 'text-muted-foreground opacity-30 cursor-pointer'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>

            {/* Journal Section */}
            <div className="flex flex-col gap-3">
              <span className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                Journal
              </span>
              <DebouncedTextarea
                placeholder="How was your day?"
                className="min-h-[120px] resize-none rounded-2xl bg-muted/20 border-border text-base p-4"
                initialValue={journal}
                onChange={(newVal) => updateDraft(() => ({ journal: newVal }))}
              />
            </div>

            {/* Custom Questions Section */}
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between border-b pb-2">
                <span className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  Custom Questions
                </span>
                <div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={addQuestion}
                    className="h-8 px-3 text-xs font-semibold rounded-full bg-muted/50"
                  >
                    <Plus className="h-3 w-3 mr-1" /> Add
                  </Button>
                </div>
              </div>
              {customQuestions.map((q) => (
                <div
                  key={q.id}
                  className="flex flex-col gap-3 p-4 bg-muted/10 rounded-2xl border border-border/50 group transition-colors hover:bg-muted/20"
                >
                  <div className="flex items-center gap-2">
                    <GripVertical className="h-5 w-5 text-muted-foreground/30 cursor-grab" />
                    <DebouncedInput
                      initialValue={q.question}
                      onChange={(newVal) => updateQuestion(q.id, 'question', newVal)}
                      className="h-9 font-semibold bg-transparent border-none px-0 shadow-none focus-visible:ring-0 text-base"
                      placeholder="Question..."
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity"
                      onClick={() => removeQuestion(q.id)}
                      aria-label="Remove question"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <DebouncedTextarea
                    initialValue={q.answer}
                    onChange={(newVal) => updateQuestion(q.id, 'answer', newVal)}
                    className="min-h-[80px] resize-none text-base bg-background border-border/50 focus-visible:ring-1 rounded-xl p-3"
                    placeholder="Your answer..."
                  />
                </div>
              ))}
            </div>

            {/* Habits Section */}
            <div className="flex flex-col gap-4 mb-20 lg:mb-4">
              <div className="flex items-center justify-between border-b pb-2">
                <span className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  Daily Habits
                </span>
              </div>
              <div className="flex flex-col gap-2">
                <Habits passedDate={date} hideDatePicker={true} />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
