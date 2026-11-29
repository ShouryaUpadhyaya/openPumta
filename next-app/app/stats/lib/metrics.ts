import { getLocalIsoDate, parseLocalIsoDate } from '@/lib/utils';
// ─── Pure metric computation functions ──────────────────────────────────────
// No side effects, no React, no API calls. Just math on data.

/** Gives the day ("YYYY-MM-DD") a moment counts towards; see useDayOf */
type DayOf = (at: Date) => string;

// ═══════════════════════════════════════════════════════════════════════════════
// OVERVIEW METRICS (used by OverviewGrid)
// ═══════════════════════════════════════════════════════════════════════════════

export function computeFocusTrend(focusArray: { date: string; focusTimeSecs: number }[]) {
  if (!focusArray?.length)
    return { thisWeek: 0, prevWeek: 0, pctChange: 0, direction: 'flat' as const, avgDaily: 0 };
  const last7 = focusArray.slice(-7);
  const prev7 = focusArray.slice(-14, -7);
  const thisWeek = last7.reduce((s, d) => s + d.focusTimeSecs, 0);
  const prevWeek = prev7.reduce((s, d) => s + d.focusTimeSecs, 0);
  const pctChange =
    prevWeek > 0 ? Math.round(((thisWeek - prevWeek) / prevWeek) * 100) : thisWeek > 0 ? 100 : 0;
  const direction =
    pctChange > 5 ? ('up' as const) : pctChange < -5 ? ('down' as const) : ('flat' as const);
  return { thisWeek, prevWeek, pctChange, direction, avgDaily: Math.round(thisWeek / 7) };
}

export function computeSubjectDistribution(subjects: any[]) {
  if (!subjects?.length) return [];
  return subjects
    .map((s: any) => {
      const totalSecs = (s.subjectLogs || [])
        .filter((l: any) => l.endedAt)
        .reduce((sum: number, l: any) => {
          const dur = (new Date(l.endedAt).getTime() - new Date(l.startedAt).getTime()) / 1000;
          return sum + Math.max(0, dur);
        }, 0);
      return {
        name: s.name,
        value: Math.round(totalSecs / 60),
        color: s.color || '#f97316',
        goalSecs: s.goalWorkSecs || 0,
      };
    })
    .filter((s: any) => s.value > 0)
    .sort((a: any, b: any) => b.value - a.value);
}

export function computeGoalProgress(subjects: any[], dayOf: DayOf = getLocalIsoDate) {
  if (!subjects?.length) return [];
  const today = dayOf(new Date());
  return subjects
    .filter((s: any) => s.goalWorkSecs > 0)
    .map((s: any) => {
      const todaySecs = (s.subjectLogs || [])
        .filter((l: any) => l.endedAt && dayOf(new Date(l.startedAt)) === today)
        .reduce((sum: number, l: any) => {
          return (
            sum +
            Math.max(0, (new Date(l.endedAt).getTime() - new Date(l.startedAt).getTime()) / 1000)
          );
        }, 0);
      return {
        name: s.name,
        color: s.color || '#f97316',
        actual: Math.round(todaySecs),
        goal: s.goalWorkSecs,
        pct: Math.min(100, Math.round((todaySecs / s.goalWorkSecs) * 100)),
      };
    });
}

export function computeHabitStreaks(habits: any[], dayOf: DayOf = getLocalIsoDate) {
  if (!habits?.length) return [];
  return habits.map((h: any) => {
    const logs = (h.log || []).filter((l: any) => !l.deleted);
    const doneDays = new Set(logs.map((l: any) => dayOf(new Date(l.startedAt))));
    let streak = 0;
    const d = parseLocalIsoDate(dayOf(new Date()));
    while (doneDays.has(getLocalIsoDate(d))) {
      streak++;
      d.setDate(d.getDate() - 1);
    }
    const consistency = Math.round((doneDays.size / 21) * 100);
    return {
      name: h.name,
      streak,
      consistency,
      difficulty: h.difficulty,
      daysCompleted: doneDays.size,
      id: h.id, // helpful for rendering
      badDayPlans: logs.filter((l: any) => l.isBadDayPlan).length, // count of MVH completions
    };
  });
}

export function computeBounceBacks(habits: any[]) {
  if (!habits?.length) return { total: 0, rate: 0, byHabit: [] };

  let totalBounceBacks = 0;
  let totalMissedDays = 0;

  const byHabit = habits.map((h: any) => {
    const logs = (h.log || []).filter((l: any) => !l.deleted);
    if (!logs.length) return { name: h.name, bounceBacks: 0, missedDays: 0, rate: 0 };

    // Sort logs by date ascending
    const sortedDates = [
      ...new Set<string>(logs.map((l: any) => getLocalIsoDate(new Date(l.startedAt)))),
    ].sort();

    const firstDate = parseLocalIsoDate(sortedDates[0]);
    const today = new Date();
    today.setHours(23, 59, 59, 999);

    let bounceBacks = 0;
    let missedDays = 0;

    let curDate = new Date(firstDate);
    const dateSet = new Set(sortedDates);

    let wasMissedYesterday = false;

    while (curDate <= today) {
      const dStr = getLocalIsoDate(curDate);
      const isCompleted = dateSet.has(dStr);

      if (!isCompleted) {
        missedDays++;
        wasMissedYesterday = true;
      } else {
        if (wasMissedYesterday) {
          bounceBacks++;
        }
        wasMissedYesterday = false;
      }
      curDate.setDate(curDate.getDate() + 1);
    }

    totalBounceBacks += bounceBacks;
    totalMissedDays += missedDays;

    return {
      name: h.name,
      bounceBacks,
      missedDays,
      rate: missedDays > 0 ? Math.round((bounceBacks / missedDays) * 100) : 100,
    };
  });

  return {
    total: totalBounceBacks,
    missed: totalMissedDays,
    rate: totalMissedDays > 0 ? Math.round((totalBounceBacks / totalMissedDays) * 100) : 100,
    byHabit,
  };
}

export function computeIdentityMilestones(habits: any[]) {
  if (!habits?.length) return [];

  const MILESTONES = [
    { threshold: 365, title: 'Unstoppable' },
    { threshold: 100, title: 'Identity Forged' },
    { threshold: 50, title: 'System Builder' },
    { threshold: 21, title: 'Consistent' },
    { threshold: 7, title: 'Initiate' },
    { threshold: 0, title: 'Novice' },
  ];

  return habits.map((h: any) => {
    const completions = (h.log || []).filter((l: any) => !l.deleted).length;
    const currentTier = MILESTONES.find((m) => completions >= m.threshold) || MILESTONES[5];
    const nextTier = MILESTONES.slice()
      .reverse()
      .find((m) => m.threshold > completions);

    return {
      name: h.name,
      completions,
      currentTier: currentTier.title,
      nextTier: nextTier ? nextTier.title : 'Max Level',
      progressToNext: nextTier ? Math.round((completions / nextTier.threshold) * 100) : 100,
    };
  });
}

export function computeTaskCompletion(todos: any[]) {
  if (!todos?.length)
    return { done: 0, total: 0, rate: 0, cancelled: 0, pending: 0, inProgress: 0 };
  const done = todos.filter((t: any) => t.status === 'DONE').length;
  const cancelled = todos.filter((t: any) => t.status === 'CANCELLED').length;
  const pending = todos.filter((t: any) => t.status === 'PENDING').length;
  const inProgress = todos.filter((t: any) => t.status === 'IN_PROGRESS').length;
  return {
    done,
    total: todos.length,
    rate: todos.length > 0 ? Math.round((done / todos.length) * 100) : 0,
    cancelled,
    pending,
    inProgress,
  };
}

export function computeBurnoutRisk(
  focusTrend: ReturnType<typeof computeFocusTrend>,
  moodAvg: number | null,
  habitConsistency: number,
) {
  let score = 0;
  const reasons: string[] = [];
  if (focusTrend.direction === 'down') {
    score += focusTrend.pctChange <= -30 ? 2 : 1;
    reasons.push(`Focus declining ${Math.abs(focusTrend.pctChange)}%`);
  }
  if (moodAvg !== null && moodAvg <= 2.5) {
    score += 2;
    reasons.push(`Low mood (${moodAvg}/5)`);
  }
  if (habitConsistency < 40) {
    score += 2;
    reasons.push(`Low habit consistency (${habitConsistency}%)`);
  } else if (habitConsistency < 60) {
    score += 1;
    reasons.push(`Habit consistency slipping`);
  }
  return { level: score >= 4 ? 'high' : score >= 2 ? 'moderate' : 'low', score, reasons };
}

export function computeProductivityScore(
  goalPct: number,
  habitPct: number,
  taskRate: number,
  moodNorm: number,
) {
  return Math.round(0.4 * goalPct + 0.3 * habitPct + 0.2 * taskRate + 0.1 * moodNorm);
}

// ═══════════════════════════════════════════════════════════════════════════════
// DETAILED METRICS (used by DetailedView)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Focus Deep Dive ─────────────────────────────────────────────────────────

/** Average + longest + count of study sessions */
export function computeSessionStats(subjects: any[]) {
  const allLogs: { start: Date; end: Date; durationSecs: number }[] = [];
  (subjects || []).forEach((s: any) => {
    (s.subjectLogs || [])
      .filter((l: any) => l.endedAt)
      .forEach((l: any) => {
        const start = new Date(l.startedAt);
        const end = new Date(l.endedAt);
        const dur = Math.max(0, (end.getTime() - start.getTime()) / 1000);
        if (dur > 0) allLogs.push({ start, end, durationSecs: dur });
      });
  });
  if (!allLogs.length)
    return {
      avgDurationMins: 0,
      longestMins: 0,
      totalSessions: 0,
      sessionsPerDay: [] as { date: string; count: number }[],
    };
  const avg = allLogs.reduce((s, l) => s + l.durationSecs, 0) / allLogs.length / 60;
  const longest = Math.max(...allLogs.map((l) => l.durationSecs)) / 60;
  const byDay: Record<string, number> = {};
  allLogs.forEach((l) => {
    const k = getLocalIsoDate(l.start);
    byDay[k] = (byDay[k] || 0) + 1;
  });
  const sessionsPerDay = Object.entries(byDay)
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    avgDurationMins: Math.round(avg * 10) / 10,
    longestMins: Math.round(longest * 10) / 10,
    totalSessions: allLogs.length,
    sessionsPerDay,
  };
}

/** Hour-of-day histogram (0-23) showing when the user studies most */
export function computePeakHours(subjects: any[]) {
  const hours = new Array(24).fill(0);
  (subjects || []).forEach((s: any) => {
    (s.subjectLogs || [])
      .filter((l: any) => l.endedAt)
      .forEach((l: any) => {
        const h = new Date(l.startedAt).getHours();
        const dur = Math.max(
          0,
          (new Date(l.endedAt).getTime() - new Date(l.startedAt).getTime()) / 1000 / 60,
        );
        hours[h] += dur;
      });
  });
  const maxVal = Math.max(...hours, 1);
  return hours.map((mins, hour) => ({
    hour,
    mins: Math.round(mins),
    label: `${hour.toString().padStart(2, '0')}:00`,
    intensity: mins / maxVal, // 0-1 for heatmap coloring
  }));
}

/** Average focus per day of week (Mon-Sun) */
export function computeDayOfWeekPattern(subjects: any[]) {
  const days: Record<number, number[]> = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  (subjects || []).forEach((s: any) => {
    (s.subjectLogs || [])
      .filter((l: any) => l.endedAt)
      .forEach((l: any) => {
        const d = new Date(l.startedAt);
        const dur = Math.max(0, (new Date(l.endedAt).getTime() - d.getTime()) / 1000 / 3600);
        days[d.getDay()].push(dur);
      });
  });
  return Object.entries(days).map(([dayIdx, hrs]) => ({
    day: dayNames[Number(dayIdx)],
    avgHours: hrs.length ? Math.round((hrs.reduce((a, b) => a + b, 0) / hrs.length) * 10) / 10 : 0,
    totalSessions: hrs.length,
  }));
}

/** Consecutive calendar days with at least 1 completed focus session */
export function computeFocusStreak(subjects: any[], dayOf: DayOf = getLocalIsoDate) {
  const allDays = new Set<string>();
  (subjects || []).forEach((s: any) => {
    (s.subjectLogs || [])
      .filter((l: any) => l.endedAt)
      .forEach((l: any) => {
        allDays.add(dayOf(new Date(l.startedAt)));
      });
  });
  let streak = 0;
  const d = parseLocalIsoDate(dayOf(new Date()));
  while (allDays.has(getLocalIsoDate(d))) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

/** Average gap between consecutive sessions on the same day */
export function computeImplicitBreaks(subjects: any[]) {
  const logsByDay: Record<string, { start: number; end: number }[]> = {};
  (subjects || []).forEach((s: any) => {
    (s.subjectLogs || [])
      .filter((l: any) => l.endedAt)
      .forEach((l: any) => {
        const key = getLocalIsoDate(new Date(l.startedAt));
        if (!logsByDay[key]) logsByDay[key] = [];
        logsByDay[key].push({
          start: new Date(l.startedAt).getTime(),
          end: new Date(l.endedAt).getTime(),
        });
      });
  });
  const breaks: number[] = [];
  Object.values(logsByDay).forEach((dayLogs) => {
    const sorted = dayLogs.sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      const gap = (sorted[i].start - sorted[i - 1].end) / 1000 / 60; // minutes
      if (gap > 0 && gap < 480) breaks.push(gap); // ignore gaps > 8h
    }
  });
  return {
    avgBreakMins: breaks.length ? Math.round(breaks.reduce((a, b) => a + b, 0) / breaks.length) : 0,
    shortestMins: breaks.length ? Math.round(Math.min(...breaks)) : 0,
    longestMins: breaks.length ? Math.round(Math.max(...breaks)) : 0,
    totalBreaks: breaks.length,
  };
}

/** Context-switching: count distinct log entries per day */
export function computeContextSwitching(subjects: any[]) {
  const countByDay: Record<string, number> = {};
  (subjects || []).forEach((s: any) => {
    (s.subjectLogs || [])
      .filter((l: any) => l.endedAt)
      .forEach((l: any) => {
        const k = getLocalIsoDate(new Date(l.startedAt));
        countByDay[k] = (countByDay[k] || 0) + 1;
      });
  });
  const counts = Object.values(countByDay);
  const avg = counts.length
    ? Math.round((counts.reduce((a, b) => a + b, 0) / counts.length) * 10) / 10
    : 0;
  const highSwitchDays = counts.filter((c) => c >= 8).length;
  return {
    avgSessionsPerDay: avg,
    highSwitchDays,
    data: Object.entries(countByDay)
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
}

// ── Task Deep Dive ──────────────────────────────────────────────────────────

/** Status breakdown for visualization */
export function computeTaskStatusDistribution(todos: any[]) {
  if (!todos?.length) return [];
  const statuses: Record<string, { count: number; color: string }> = {
    DONE: { count: 0, color: '#22c55e' },
    IN_PROGRESS: { count: 0, color: '#3b82f6' },
    PENDING: { count: 0, color: '#f59e0b' },
    CANCELLED: { count: 0, color: '#ef4444' },
  };
  todos.forEach((t: any) => {
    if (statuses[t.status]) statuses[t.status].count++;
  });
  return Object.entries(statuses).map(([status, { count, color }]) => ({
    status,
    count,
    color,
    pct: Math.round((count / todos.length) * 100),
  }));
}

/** Tasks past their due date that aren't done */
export function computeOverdueTasks(todos: any[]) {
  const now = new Date();
  const overdue = (todos || []).filter(
    (t: any) => t.dueDate && new Date(t.dueDate) < now && t.status !== 'DONE' && !t.deleted,
  );
  return {
    count: overdue.length,
    tasks: overdue
      .slice(0, 5)
      .map((t: any) => ({ title: t.title, dueDate: t.dueDate, priority: t.priority })),
  };
}

/** Time between creating a task and first starting work on it */
export function computeProcrastinationDelta(todos: any[]) {
  const deltas: { title: string; priority: number; deltaMins: number }[] = [];
  (todos || []).forEach((t: any) => {
    const firstLog = (t.toDoLog || []).sort(
      (a: any, b: any) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime(),
    )[0];
    if (firstLog) {
      const delta =
        (new Date(firstLog.startedAt).getTime() - new Date(t.createdAt).getTime()) / 1000 / 60;
      if (delta > 0)
        deltas.push({ title: t.title, priority: t.priority, deltaMins: Math.round(delta) });
    }
  });
  const avg = deltas.length
    ? Math.round(deltas.reduce((s, d) => s + d.deltaMins, 0) / deltas.length)
    : 0;
  // group by priority
  const byPriority: Record<number, number[]> = {};
  deltas.forEach((d) => {
    if (!byPriority[d.priority]) byPriority[d.priority] = [];
    byPriority[d.priority].push(d.deltaMins);
  });
  const priorityAvgs = Object.entries(byPriority).map(([p, mins]) => ({
    priority: Number(p),
    avgMins: Math.round(mins.reduce((a, b) => a + b, 0) / mins.length),
  }));
  return { avgMins: avg, count: deltas.length, byPriority: priorityAvgs };
}

/** Cancellation rate */
export function computeCancellationRate(todos: any[]) {
  if (!todos?.length) return 0;
  return Math.round(
    (todos.filter((t: any) => t.status === 'CANCELLED').length / todos.length) * 100,
  );
}

/** Average time from creation to completion for DONE tasks */
export function computeAvgCompletionTime(todos: any[]) {
  const doneTasks = (todos || []).filter((t: any) => t.status === 'DONE' && t.completedAt);
  if (!doneTasks.length) return { avgHours: 0, count: 0 };
  const totalMins = doneTasks.reduce((s: number, t: any) => {
    return s + (new Date(t.completedAt).getTime() - new Date(t.createdAt).getTime()) / 1000 / 60;
  }, 0);
  return {
    avgHours: Math.round((totalMins / doneTasks.length / 60) * 10) / 10,
    count: doneTasks.length,
  };
}

/** Logged work time across all todo logs */
export function computeTaskWorkTime(todos: any[]) {
  let totalSecs = 0;
  (todos || []).forEach((t: any) => {
    (t.toDoLog || [])
      .filter((l: any) => l.endedAt)
      .forEach((l: any) => {
        totalSecs += Math.max(
          0,
          (new Date(l.endedAt).getTime() - new Date(l.startedAt).getTime()) / 1000,
        );
      });
  });
  return Math.round((totalSecs / 60) * 10) / 10; // minutes
}

// ── Habit Deep Dive ─────────────────────────────────────────────────────────

/** Group habits by difficulty and compute avg consistency */
export function computeHabitDifficultyBreakdown(habits: any[]) {
  const groups: Record<string, { count: number; totalConsistency: number; color: string }> = {
    HIGH: { count: 0, totalConsistency: 0, color: '#ef4444' },
    MID: { count: 0, totalConsistency: 0, color: '#f59e0b' },
    LOW: { count: 0, totalConsistency: 0, color: '#22c55e' },
  };
  const streaks = computeHabitStreaks(habits);
  streaks.forEach((h) => {
    const diff = h.difficulty || 'MID';
    if (groups[diff]) {
      groups[diff].count++;
      groups[diff].totalConsistency += h.consistency;
    }
  });
  return Object.entries(groups)
    .filter(([, g]) => g.count > 0)
    .map(([difficulty, g]) => ({
      difficulty,
      avgConsistency: Math.round(g.totalConsistency / g.count),
      count: g.count,
      color: g.color,
    }));
}

/** Hour-of-day when habits are completed */
export function computeHabitTimeOfDay(habits: any[]) {
  const hours = new Array(24).fill(0);
  (habits || []).forEach((h: any) => {
    (h.log || [])
      .filter((l: any) => !l.deleted)
      .forEach((l: any) => {
        hours[new Date(l.startedAt).getHours()]++;
      });
  });
  const max = Math.max(...hours, 1);
  return hours.map((count, hour) => ({
    hour,
    count,
    label: `${hour.toString().padStart(2, '0')}:00`,
    intensity: count / max,
  }));
}

// ── Mood/Performance Balance ─────────────────────────────────────────────────

/** Compute performance balance from core app pillars */
export function computePerformanceBalance(
  focusTrend: ReturnType<typeof computeFocusTrend>,
  ratingStats: any,
  habitConsistency: number,
  taskRate: number,
) {
  const metrics = [
    {
      label: 'Focus Trend',
      value: focusTrend.direction === 'up' ? 80 : focusTrend.direction === 'down' ? 30 : 55,
      icon: '📈',
    },
    {
      label: 'Mood',
      value: ratingStats?.weeklyAverage ? (ratingStats.weeklyAverage / 5) * 100 : 50,
      icon: '😊',
    },
    { label: 'Habits', value: habitConsistency, icon: '🔥' },
    { label: 'Task Rate', value: taskRate, icon: '✅' },
  ];
  const overall = Math.round(metrics.reduce((s, m) => s + m.value, 0) / metrics.length);
  return { metrics, overall };
}

// ═══════════════════════════════════════════════════════════════════════════════
// EXPORT BUNDLE — for JSON export
// ═══════════════════════════════════════════════════════════════════════════════

export function computeAllMetricsBundle(
  statsData: any,
  subjects: any[],
  habitsData: any[],
  todos: any[],
  ratingStats: any,
) {
  const focusTrend = computeFocusTrend(statsData?.focusTimeArray || []);
  const habitStreaks = computeHabitStreaks(habitsData || []);
  const overallHabitConsistency = habitStreaks.length
    ? Math.round(
        habitStreaks.reduce((s: number, h: any) => s + h.consistency, 0) / habitStreaks.length,
      )
    : 0;
  const taskCompletion = computeTaskCompletion(todos);
  const burnout = computeBurnoutRisk(
    focusTrend,
    ratingStats?.weeklyAverage ?? null,
    overallHabitConsistency,
  );
  const goalProgress = computeGoalProgress(subjects);
  const avgGoalPct = goalProgress.length
    ? Math.round(goalProgress.reduce((s: number, g: any) => s + g.pct, 0) / goalProgress.length)
    : 0;
  const moodNorm = ratingStats?.weeklyAverage ? (ratingStats.weeklyAverage / 5) * 100 : 50;

  // Compute new BlockNote review metrics
  const reviewHistory = ratingStats?.history || [];
  const todayContent =
    reviewHistory.find((h: any) => h.date.startsWith(getLocalIsoDate(new Date())))?.content || [];

  return {
    generatedAt: new Date().toISOString(),
    overview: {
      focusTrend,
      subjectDistribution: computeSubjectDistribution(subjects),
      goalProgress,
      habitStreaks,
      taskCompletion,
      burnout,
      productivityScore: computeProductivityScore(
        avgGoalPct,
        overallHabitConsistency,
        taskCompletion.rate,
        moodNorm,
      ),
      reviewInsights: computeReviewInsights(todayContent),
    },
    detailed: {
      sessionStats: computeSessionStats(subjects),
      peakHours: computePeakHours(subjects),
      dayOfWeekPattern: computeDayOfWeekPattern(subjects),
      focusStreak: computeFocusStreak(subjects),
      implicitBreaks: computeImplicitBreaks(subjects),
      contextSwitching: computeContextSwitching(subjects),
      taskStatusDistribution: computeTaskStatusDistribution(todos),
      overdueTasks: computeOverdueTasks(todos),
      procrastinationDelta: computeProcrastinationDelta(todos),
      cancellationRate: computeCancellationRate(todos),
      avgCompletionTime: computeAvgCompletionTime(todos),
      taskWorkTime: computeTaskWorkTime(todos),
      habitDifficultyBreakdown: computeHabitDifficultyBreakdown(habitsData),
      habitTimeOfDay: computeHabitTimeOfDay(habitsData),
      habitBounceBacks: computeBounceBacks(habitsData),
      habitIdentity: computeIdentityMilestones(habitsData),
      checkboxAnalytics: computeCheckboxAnalytics(reviewHistory),
      correlationInsights: computeCorrelationInsights(reviewHistory),
      reviewStreaks: computeReviewStreaks(reviewHistory),
    },
    mood: ratingStats,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// BLOCKNOTE REVIEW ANALYTICS
// ═══════════════════════════════════════════════════════════════════════════════

// The server sends a review's calendar day as UTC midnight; as a local time that would be the
// day before west of UTC, so only the date part is used
const reviewDay = (review: { date: string }) => review.date.slice(0, 10);

export function extractCheckboxes(content: any): { text: string; checked: boolean }[] {
  if (!content) return [];

  // New structured format
  if (!Array.isArray(content) && content.habits && Array.isArray(content.habits)) {
    return content.habits
      .map((h: any) => ({
        text: h.text?.trim() || '',
        checked: !!h.checked,
      }))
      .filter((h: { text: string }) => h.text);
  }

  // Fallback: Old BlockNote format (Array of blocks)
  if (Array.isArray(content)) {
    let result: { text: string; checked: boolean }[] = [];

    for (const block of content) {
      if (block.type === 'checkListItem') {
        let text = '';
        if (Array.isArray(block.content)) {
          text = block.content.map((c: any) => c.text || '').join('');
        } else if (typeof block.content === 'string') {
          text = block.content;
        }

        const trimmedText = text.trim();
        if (trimmedText) {
          result.push({ text: trimmedText, checked: !!block.props?.checked });
        }
      }

      if (block.children && Array.isArray(block.children)) {
        result = result.concat(extractCheckboxes(block.children)); // recursively extract
      }
    }

    return result;
  }

  return [];
}

export function computeReviewInsights(todayContent: any[]) {
  const checkboxes = extractCheckboxes(todayContent);
  const total = checkboxes.length;
  const completed = checkboxes.filter((c) => c.checked).length;

  return {
    total,
    completed,
    completionRate: total > 0 ? Math.round((completed / total) * 100) : 0,
    items: checkboxes,
  };
}

export function computeCheckboxAnalytics(history: any[]) {
  if (!history?.length) return [];

  // Track stats per unique checkbox text
  const statsMap = new Map<
    string,
    {
      totalDaysPresent: number;
      completedDays: number;
      daysCheckedSet: Set<string>;
    }
  >();

  // Sort history ascending to compute streaks properly
  const sortedHistory = [...history].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
  );

  sortedHistory.forEach((day) => {
    const checkboxes = extractCheckboxes(day.content);
    // Deduplicate identical checkboxes in the same day (rare but possible)
    const uniqueDayCheckboxes = new Map<string, boolean>();
    checkboxes.forEach((c) => {
      // If it appears multiple times, consider it checked if ANY instance is checked
      if (uniqueDayCheckboxes.has(c.text)) {
        uniqueDayCheckboxes.set(c.text, uniqueDayCheckboxes.get(c.text) || c.checked);
      } else {
        uniqueDayCheckboxes.set(c.text, c.checked);
      }
    });

    uniqueDayCheckboxes.forEach((checked, text) => {
      if (!statsMap.has(text)) {
        statsMap.set(text, { totalDaysPresent: 0, completedDays: 0, daysCheckedSet: new Set() });
      }
      const entry = statsMap.get(text)!;
      entry.totalDaysPresent++;
      if (checked) {
        entry.completedDays++;
        entry.daysCheckedSet.add(reviewDay(day));
      }
    });
  });

  const results = Array.from(statsMap.entries()).map(([name, data]) => {
    // Calculate streak
    let streak = 0;
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    while (data.daysCheckedSet.has(getLocalIsoDate(d))) {
      streak++;
      d.setDate(d.getDate() - 1);
    }

    return {
      name,
      completionRate: Math.round((data.completedDays / data.totalDaysPresent) * 100),
      streak,
      missedDays: data.totalDaysPresent - data.completedDays,
      totalDays: data.totalDaysPresent,
    };
  });

  return results.sort((a, b) => b.completionRate - a.completionRate);
}

export function computeCorrelationInsights(history: any[]) {
  if (!history?.length) return [];

  const statsMap = new Map<
    string,
    {
      checkedRatings: number[];
      uncheckedRatings: number[];
    }
  >();

  history.forEach((day) => {
    // Only consider days where a rating was actually given
    if (day.rating && day.rating > 0) {
      const checkboxes = extractCheckboxes(day.content);
      const uniqueDayCheckboxes = new Map<string, boolean>();
      checkboxes.forEach((c) => {
        if (uniqueDayCheckboxes.has(c.text)) {
          uniqueDayCheckboxes.set(c.text, uniqueDayCheckboxes.get(c.text) || c.checked);
        } else {
          uniqueDayCheckboxes.set(c.text, c.checked);
        }
      });

      uniqueDayCheckboxes.forEach((checked, text) => {
        if (!statsMap.has(text)) {
          statsMap.set(text, { checkedRatings: [], uncheckedRatings: [] });
        }
        const entry = statsMap.get(text)!;
        if (checked) {
          entry.checkedRatings.push(day.rating);
        } else {
          entry.uncheckedRatings.push(day.rating);
        }
      });
    }
  });

  const results = Array.from(statsMap.entries()).map(([name, data]) => {
    const avgChecked = data.checkedRatings.length
      ? data.checkedRatings.reduce((a, b) => a + b, 0) / data.checkedRatings.length
      : 0;
    const avgUnchecked = data.uncheckedRatings.length
      ? data.uncheckedRatings.reduce((a, b) => a + b, 0) / data.uncheckedRatings.length
      : 0;

    return {
      name,
      avgRatingWhenChecked: Math.round(avgChecked * 10) / 10,
      avgRatingWhenUnchecked: Math.round(avgUnchecked * 10) / 10,
      diff: Math.round((avgChecked - avgUnchecked) * 10) / 10,
      occurrences: data.checkedRatings.length + data.uncheckedRatings.length,
    };
  });

  // Filter out items that don't have enough data (e.g., need at least 1 checked and 1 unchecked)
  return results
    .filter((r) => r.avgRatingWhenChecked > 0 && r.avgRatingWhenUnchecked > 0)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
}

export function computeReviewStreaks(history: any[]) {
  if (!history?.length) return { currentStreak: 0, longestStreak: 0, consistency: 0 };

  // A review is counted if rating > 0 OR content has checkboxes OR content is a non-empty array OR content is a non-empty object
  const activeDays = new Set(
    history
      .filter((h) => {
        if (h.rating > 0) return true;
        if (!h.content) return false;

        // Checkboxes exist
        if (extractCheckboxes(h.content).length > 0) return true;

        // Check if there is a journal entry or custom questions answered
        if (!Array.isArray(h.content)) {
          if (h.content.journal && h.content.journal.trim() !== '') return true;
          if (
            h.content.customQuestions &&
            Array.isArray(h.content.customQuestions) &&
            h.content.customQuestions.some((q: any) => q.answer && q.answer.trim() !== '')
          )
            return true;
          return false;
        }

        // Old BlockNote format: length > 0
        return h.content.length > 0;
      })
      .map(reviewDay),
  );

  let currentStreak = 0;
  const d = new Date();
  d.setHours(0, 0, 0, 0);

  // Check if today is completed
  if (activeDays.has(getLocalIsoDate(d))) {
    currentStreak++;
    d.setDate(d.getDate() - 1);
  } else {
    // If today is not completed, check if yesterday was (to keep streak alive)
    d.setDate(d.getDate() - 1);
    if (activeDays.has(getLocalIsoDate(d))) {
      currentStreak++;
      d.setDate(d.getDate() - 1);
    }
  }

  while (activeDays.has(getLocalIsoDate(d))) {
    currentStreak++;
    d.setDate(d.getDate() - 1);
  }

  // Calc longest streak by sorting active days
  const sortedDays = Array.from(activeDays).sort();
  let longestStreak = 0;
  let tempStreak = 0;
  let prevDate = null;

  for (const dateStr of sortedDays) {
    const curDate = new Date(dateStr);
    if (!prevDate) {
      tempStreak = 1;
    } else {
      const diffDays = Math.round((curDate.getTime() - prevDate.getTime()) / (1000 * 3600 * 24));
      if (diffDays === 1) {
        tempStreak++;
      } else {
        longestStreak = Math.max(longestStreak, tempStreak);
        tempStreak = 1;
      }
    }
    prevDate = curDate;
  }
  longestStreak = Math.max(longestStreak, tempStreak);

  // Calc 90 day consistency
  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
  ninetyDaysAgo.setHours(0, 0, 0, 0);

  const recentActiveDays = sortedDays.filter((d) => new Date(d) >= ninetyDaysAgo);
  const consistency = Math.round((recentActiveDays.length / 90) * 100);

  return { currentStreak, longestStreak, consistency };
}
