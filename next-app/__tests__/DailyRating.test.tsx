import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '@/lib/api';
import DailyRating from '@/app/components/Home/DailyRating';

vi.mock('@/lib/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const questions = [{ id: 'q1', question: 'What went well?', answer: '' }];
let review: { rating: number; content: unknown } | null;
let template: unknown;

const renderCard = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={client}>
      <DailyRating />
    </QueryClientProvider>,
  );
  const textarea = (await screen.findByPlaceholderText(
    'Journal your day here...',
  )) as HTMLTextAreaElement;
  const star = (n: number) => container.querySelectorAll('svg.lucide-star')[n - 1].parentElement!;
  return { textarea, star };
};
const posts = () => vi.mocked(api.post).mock.calls.map((c) => c[1] as Record<string, unknown>);

describe('dashboard review card', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    review = null;
    template = null;
    vi.mocked(api.get).mockImplementation(async (url) =>
      url === '/daily-rating/stats'
        ? { data: { data: { history: [] } } }
        : { data: { data: { rating: review, template } } },
    );
    vi.mocked(api.post).mockResolvedValue({ data: { data: {} } });
  });

  it('does not overwrite just-typed text with the old journal when a star is clicked', async () => {
    review = { rating: 3, content: { journal: 'old', customQuestions: [] } };
    const { textarea, star } = await renderCard();

    fireEvent.focus(textarea);
    fireEvent.change(textarea, { target: { value: 'new text' } });
    fireEvent.blur(textarea);
    fireEvent.click(star(5));

    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[0]).toMatchObject({ content: { journal: 'new text' } });
    expect(posts()[1]).toMatchObject({ rating: 5 });
    expect(posts()[1].content).toBeUndefined();
  });

  it("keeps the template's questions when the day is started from the dashboard", async () => {
    template = { journal: '', customQuestions: questions };
    const { textarea } = await renderCard();

    fireEvent.focus(textarea);
    fireEvent.change(textarea, { target: { value: 'hello' } });
    fireEvent.blur(textarea);

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].content).toEqual({ journal: 'hello', customQuestions: questions });
  });
});
