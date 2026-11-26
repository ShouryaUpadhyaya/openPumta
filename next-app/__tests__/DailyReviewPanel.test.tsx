import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '@/lib/api';
import DailyReviewPanel from '@/app/components/Home/review/DailyReviewPanel';

vi.mock('@/lib/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock('@/app/components/Home/Habits', () => ({ default: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const day = (d: number) => new Date(2026, 5, d, 12);
type Review = { rating: number; content: unknown } | null;
let reviews: Record<string, Review>;
let template: unknown;

const panel = (client: QueryClient, date: Date) => (
  <QueryClientProvider client={client}>
    <DailyReviewPanel date={date} onDateChange={() => {}} />
  </QueryClientProvider>
);
const journal = () => screen.getByPlaceholderText('How was your day?') as HTMLTextAreaElement;
const posts = () => vi.mocked(api.post).mock.calls.map((c) => c[1] as Record<string, unknown>);

describe('DailyReviewPanel', () => {
  let client: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    template = null;
    reviews = {
      '2026-06-10': { rating: 4, content: { journal: 'day ten', customQuestions: [] } },
      '2026-06-11': { rating: 2, content: { journal: 'day eleven', customQuestions: [] } },
    };
    vi.mocked(api.get).mockImplementation(async (_url, config) => ({
      data: { data: { rating: reviews[config?.params.date] ?? null, template } },
    }));
    vi.mocked(api.post).mockResolvedValue({ data: { data: {} } });
  });

  afterEach(() => vi.useRealTimers());

  it('saves typed text once, with the latest value, under the open day', async () => {
    render(panel(client, day(10)));
    await waitFor(() => expect(journal().value).toBe('day ten'));
    vi.useFakeTimers({ shouldAdvanceTime: true });

    fireEvent.focus(journal());
    for (const text of ['a', 'ab', 'abc']) fireEvent.change(journal(), { target: { value: text } });
    await act(() => vi.advanceTimersByTimeAsync(3000));

    expect(posts()).toHaveLength(1);
    expect(posts()[0]).toMatchObject({ date: '2026-06-10', content: { journal: 'abc' } });
  });

  it('keeps text typed right before leaving the page', async () => {
    const { unmount } = render(panel(client, day(10)));
    await waitFor(() => expect(journal().value).toBe('day ten'));

    fireEvent.focus(journal());
    fireEvent.change(journal(), { target: { value: 'last words' } });
    unmount();

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toMatchObject({ date: '2026-06-10', content: { journal: 'last words' } });
  });

  it('sends unsaved text with a request that survives the tab closing', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    render(panel(client, day(10)));
    await waitFor(() => expect(journal().value).toBe('day ten'));

    fireEvent.focus(journal());
    fireEvent.change(journal(), { target: { value: 'closing now' } });
    visibility.mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/daily-rating',
      expect.objectContaining({ keepalive: true }),
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      date: '2026-06-10',
      content: { journal: 'closing now' },
    });
    visibility.mockRestore();
    vi.unstubAllGlobals();
  });

  it("never shows one day's text under another day while that day is loading", async () => {
    const { rerender } = render(panel(client, day(11)));
    await waitFor(() => expect(journal().value).toBe('day eleven'));
    rerender(panel(client, day(10)));
    await waitFor(() => expect(journal().value).toBe('day ten'));

    // Day 11 is cached but being refetched
    await act(() => client.invalidateQueries({ queryKey: ['dailyRating'], refetchType: 'none' }));
    vi.mocked(api.get).mockReturnValue(new Promise(() => {}));
    rerender(panel(client, day(11)));

    expect(screen.queryByDisplayValue('day ten')).toBeNull();
  });

  it("does not offer to save another day's questions as the template", async () => {
    const { rerender } = render(panel(client, day(10)));
    await waitFor(() => expect(journal().value).toBe('day ten'));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('Save Template')).toBeInTheDocument();

    rerender(panel(client, day(11)));
    await waitFor(() => expect(journal().value).toBe('day eleven'));
    expect(screen.queryByText('Save Template')).toBeNull();
  });

  it('shows old-editor reviews as text and does not throw the original away', async () => {
    reviews['2026-06-10'] = {
      rating: 5,
      content: [
        { type: 'heading', content: [{ type: 'text', text: 'Wins' }], children: [] },
        {
          type: 'checkListItem',
          props: { checked: true },
          content: [{ type: 'text', text: 'Read' }],
          children: [],
        },
      ],
    };
    render(panel(client, day(10)));
    await waitFor(() => expect(journal().value).toContain('Wins'));
    expect(journal().value).toContain('Read');

    fireEvent.focus(journal());
    fireEvent.change(journal(), { target: { value: journal().value + '\nmore' } });
    fireEvent.blur(journal());

    await waitFor(() => expect(posts()).toHaveLength(1));
    const saved = posts()[0].content as { journal: string; habits: unknown };
    expect(saved.journal).toContain('Wins');
    expect(saved.journal).toContain('more');
    // Checklist analytics on the stats page read this field
    expect(saved.habits).toEqual([{ text: 'Read', checked: true }]);
  });
});
