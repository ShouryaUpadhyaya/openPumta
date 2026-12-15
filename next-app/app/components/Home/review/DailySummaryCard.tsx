'use client';

import React from 'react';
import { Sparkles, RefreshCw, AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DailyReviewSummaryApiResult } from '@/lib/aiReviewSummary';

export interface DailySummaryCardProps {
  summaryResult?: DailyReviewSummaryApiResult;
  isGenerating: boolean;
  errorMessage?: string | null;
  hasContent: boolean;
  onGenerate: () => void;
}

export default function DailySummaryCard({
  summaryResult,
  isGenerating,
  errorMessage,
  hasContent,
  onGenerate,
}: DailySummaryCardProps) {
  const summary = summaryResult?.summary;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between border-b pb-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <span className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
            AI Summary
          </span>
        </div>
        <Button
          type="button"
          variant={summary ? 'outline' : 'default'}
          size="sm"
          disabled={!hasContent || isGenerating}
          onClick={onGenerate}
          className="h-8 px-3 text-xs font-semibold rounded-full gap-1.5"
        >
          {isGenerating ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Summarizing...
            </>
          ) : summary ? (
            <>
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerate
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              Summarize Day
            </>
          )}
        </Button>
      </div>

      {!hasContent && !summary && !errorMessage && (
        <p className="text-xs text-muted-foreground">
          Write at least a short journal note or answer a custom prompt to generate a summary for
          this day.
        </p>
      )}

      {isGenerating && !summary && (
        <div className="p-4 rounded-2xl border border-border/50 bg-muted/10 flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
          <span>Distilling your daily review into key points...</span>
        </div>
      )}

      {errorMessage && !isGenerating && (
        <div className="p-4 rounded-2xl border border-destructive/30 bg-destructive/5 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onGenerate}
            disabled={!hasContent}
            className="h-7 px-2.5 text-xs shrink-0 text-destructive hover:text-destructive"
          >
            Retry
          </Button>
        </div>
      )}

      {summary && (
        <div className="flex flex-col gap-4 p-4 rounded-2xl border border-border/50 bg-muted/10">
          <p className="text-sm leading-relaxed text-foreground">{summary.overview}</p>

          <ul className="flex flex-col gap-1.5 pl-4 list-disc text-sm text-muted-foreground">
            {summary.keyPoints.map((point, index) => (
              <li key={index} className="leading-relaxed text-foreground/90">
                {point}
              </li>
            ))}
          </ul>

          <div className="rounded-xl bg-primary/5 border border-primary/20 px-3.5 py-2.5 text-xs sm:text-sm text-foreground">
            <span className="font-semibold text-primary mr-1.5">Takeaway:</span>
            {summary.takeaway}
          </div>

          <div className="flex items-center justify-between text-[11px] text-muted-foreground/70 pt-1">
            <span>
              {summaryResult.metadata.provider} · {summaryResult.metadata.model}
            </span>
            <span>Prompt {summaryResult.promptVersion}</span>
          </div>
        </div>
      )}
    </div>
  );
}
