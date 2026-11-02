import React from 'react';
import { ArrowUpRight, BookOpen, NotebookPen, Timer } from 'lucide-react';

const GUIDE_URL = 'https://landing.openpumta.com/';

const steps = [
  {
    icon: BookOpen,
    title: 'Add a subject',
    body: 'Anything you want to put focused time into.',
  },
  {
    icon: Timer,
    title: 'Focus with the timer',
    body: 'Pomodoro or stopwatch — time is logged to the subject.',
  },
  {
    icon: NotebookPen,
    title: 'Review your day',
    body: 'Rate it, journal, and check off your habits.',
  },
];

// First-run footer under the empty Subjects card: the core loop in three steps,
// plus a link to the full guide on the landing site.
export function HowItWorks() {
  return (
    <div className="mx-4 border-t pt-5 pb-1">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
        How OpenPumta works
      </h2>

      <ol className="grid gap-3 sm:grid-cols-3">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3 sm:flex-col sm:gap-2">
            <div className="flex items-center gap-2 shrink-0">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary tabular-nums">
                {i + 1}
              </span>
              <step.icon className="h-4 w-4 text-muted-foreground hidden sm:block" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">{step.title}</p>
              <p className="text-xs text-muted-foreground text-pretty">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <a
        href={GUIDE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="group mt-5 flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-4 py-3 transition-colors hover:bg-muted/40 hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium text-foreground">
            New here? See the full guide
          </span>
          <span className="block text-xs text-muted-foreground truncate">
            landing.openpumta.com
          </span>
        </span>
        <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
      </a>
    </div>
  );
}
