import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AddSubjectDialog } from '@/app/components/Home/Subjects/AddSubjectDialog';
import { AddHabitDialog } from '@/app/components/Home/Habits/AddHabitDialog';
import { useOnboardingStore } from '@/store/useOnboardingStore';

const createSubject = vi.fn();
vi.mock('@/hooks/useSubjects', () => ({
  useCreateSubject: () => ({ mutate: createSubject, isPending: false }),
  useArchivedSubjects: () => ({ data: [] }),
  useRestoreSubject: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/lib/api', () => ({ default: { get: vi.fn(async () => ({ data: { data: {} } })) } }));
vi.mock('@/hooks/useHabits', () => ({
  useCreateHabit: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/store/useAuthStore', () => ({ useAuthStore: () => ({ user: { id: 1 } }) }));

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const cancel = () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

describe('add dialogs', () => {
  beforeEach(() => {
    useOnboardingStore.setState({ hasSeenOnboarding: true });
    createSubject.mockClear();
  });

  it('opens empty after a cancelled subject', () => {
    render(<AddSubjectDialog habits={[]} empty={false} />);
    open(/Add Subject/);
    fireEvent.change(screen.getByPlaceholderText('Subject Name'), { target: { value: 'Maths' } });
    cancel();
    open(/Add Subject/);
    expect(screen.getByPlaceholderText('Subject Name')).toHaveValue('');
  });

  it('does not send a subject without a name', () => {
    render(<AddSubjectDialog habits={[]} empty={false} />);
    open(/Add Subject/);
    fireEvent.submit(screen.getByPlaceholderText('Subject Name').closest('form')!);
    expect(createSubject).not.toHaveBeenCalled();
  });

  it('opens empty after a cancelled habit', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AddHabitDialog habitsCount={0} subjects={[]} />
      </QueryClientProvider>,
    );
    open(/Add Habit/);
    const name = () => screen.getAllByRole('textbox')[0];
    fireEvent.change(name(), { target: { value: 'Read' } });
    cancel();
    open(/Add Habit/);
    expect(name()).toHaveValue('');
  });
});
