import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const MIN = 60_000;
const httpError = (status: number) => Object.assign(new Error('failed'), { response: { status } });

/** A fresh store (and module state) per test, as after a page load. */
const load = async () => {
  vi.resetModules();
  const api = (await import('@/lib/api')).default;
  const { useTimerStore } = await import('@/store/useTimerStore');
  vi.mocked(api.patch).mockReset().mockResolvedValue({ data: {} });
  vi.mocked(api.get)
    .mockReset()
    .mockResolvedValue({ data: { data: { lifetimeFocusMs: 5 } } });
  return { api, store: useTimerStore, patches: () => vi.mocked(api.patch).mock.calls };
};

const working = (startedAgoMs: number) => ({
  phase: 'work' as const,
  running: true,
  activeSubjectId: 7,
  phaseStartedAt: Date.now() - startedAgoMs,
  durationMs: 25 * MIN,
});

describe('timer store', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 10, 12));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.useRealTimers());

  it('ends a finished session once although every tick asks for it', async () => {
    const { store, patches } = await load();
    store.setState(working(26 * MIN));

    await Promise.all([1, 2, 3].map(() => store.getState().endWork(false)));

    expect(patches()).toHaveLength(1);
    expect(store.getState()).toMatchObject({ phase: 'shortBreak', completedPomodoros: 1 });
  });

  it('saves a session that is stopped early without counting it as a pomodoro', async () => {
    const { store, patches } = await load();
    store.setState({ ...working(5_000), completedPomodoros: 4 });

    await store.getState().endWork(true);

    expect(patches().map((c) => c[0])).toEqual(['/subject/7/endTimer']);
    expect(store.getState()).toMatchObject({
      phase: 'idle',
      running: false,
      completedPomodoros: 4,
      activeSubjectId: 7,
    });
  });

  it('counts a session stopped by hand after its full length', async () => {
    const { store } = await load();
    store.setState(working(27 * MIN));
    await store.getState().endWork(true);
    expect(store.getState()).toMatchObject({ phase: 'shortBreak', completedPomodoros: 1 });
  });

  it('starts the next session once when a break is over', async () => {
    const { store, patches } = await load();
    store.setState({
      ...working(6 * MIN),
      phase: 'shortBreak',
      durationMs: 5 * MIN,
      settings: { ...store.getState().settings, autoStartWork: true },
    });

    await Promise.all([1, 2, 3].map(() => store.getState().completeBreak()));

    expect(patches().map((c) => c[0])).toEqual(['/subject/7/startTimer']);
    expect(store.getState().phase).toBe('work');
  });

  it('keeps the session when the server cannot be reached, without retrying every tick', async () => {
    const { api, store, patches } = await load();
    store.setState(working(26 * MIN));
    vi.mocked(api.patch).mockRejectedValue(new Error('Network Error'));

    await store.getState().endWork(false);
    await store.getState().endWork(false);
    expect(patches()).toHaveLength(1);
    expect(store.getState().phase).toBe('work');

    vi.mocked(api.patch).mockResolvedValue({ data: {} });
    vi.advanceTimersByTime(MIN);
    await store.getState().endWork(false);
    expect(store.getState().phase).toBe('shortBreak');
  });

  it('can stop a session that was already closed on another device', async () => {
    const { api, store } = await load();
    store.setState({ ...working(5 * MIN), mode: 'stopwatch' });
    vi.mocked(api.patch).mockRejectedValue(httpError(404));

    await store.getState().startWork(7); // the pause button in the subject list
    expect(store.getState()).toMatchObject({ phase: 'idle', running: false });
  });

  it('forgets a subject that was archived instead of retrying it forever', async () => {
    const { api, store } = await load();
    store.setState({
      ...working(6 * MIN),
      phase: 'shortBreak',
      durationMs: 5 * MIN,
      settings: { ...store.getState().settings, autoStartWork: true },
    });
    vi.mocked(api.patch).mockRejectedValue(httpError(404));

    await store.getState().completeBreak();
    expect(store.getState()).toMatchObject({ phase: 'idle', activeSubjectId: null });
  });

  it('is not left running on the old subject when switching fails', async () => {
    const { api, store } = await load();
    store.setState(working(5 * MIN));
    vi.mocked(api.patch).mockImplementation(async (url) => {
      if (url.endsWith('startTimer')) throw httpError(500);
      return { data: {} };
    });

    await store.getState().startWork(8);
    expect(store.getState()).toMatchObject({ phase: 'idle', running: false });
  });

  it('ends the session of a subject that is being archived', async () => {
    const { store, patches } = await load();
    store.setState(working(5 * MIN));
    await store.getState().dropSubject(8);
    expect(store.getState().phase).toBe('work');

    await store.getState().dropSubject(7);
    expect(patches().map((c) => c[0])).toEqual(['/subject/7/endTimer']);
    expect(store.getState()).toMatchObject({ phase: 'idle', activeSubjectId: null });
  });

  it('uses the day the session ended on for linked habits', async () => {
    const { store, patches } = await load();
    vi.setSystemTime(new Date(2026, 5, 11, 9)); // laptop woke up the next morning
    store.setState({ ...working(0), phaseStartedAt: new Date(2026, 5, 10, 22).getTime() });

    await store.getState().endWork(false);
    expect(patches()[0][1]).toMatchObject({ from: new Date(2026, 5, 10).toISOString() });
  });

  it('refreshes lifetime focus after a session', async () => {
    const { api, store } = await load();
    store.setState(working(5 * MIN));
    await store.getState().endWork(true);
    expect(api.get).toHaveBeenCalledWith('/users/lifetime-focus');
  });

  it('follows a session that was ended in another tab', async () => {
    const { store, patches } = await load();
    store.setState(working(26 * MIN));

    const saved = JSON.parse(localStorage.getItem('timer-storage')!);
    Object.assign(saved.state, { phase: 'idle', running: false, phaseStartedAt: null });
    localStorage.setItem('timer-storage', JSON.stringify(saved));

    // This tab ticks before the storage event arrives
    await store.getState().endWork(false);
    expect(patches()).toHaveLength(0);

    store.setState(working(0));
    localStorage.setItem('timer-storage', JSON.stringify(saved));
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'timer-storage', newValue: JSON.stringify(saved) }),
    );
    expect(store.getState().phase).toBe('idle');
  });
});
