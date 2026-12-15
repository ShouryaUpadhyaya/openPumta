import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AddSubjectDialog } from '@/app/components/Home/Subjects/AddSubjectDialog';
import { useAuthStore } from '@/store/useAuthStore';
import { useOnboardingStore } from '@/store/useOnboardingStore';
import { useCreateSubject, useArchivedSubjects, useRestoreSubject } from '@/hooks/useSubjects';

vi.mock('@/store/useAuthStore', () => ({
  useAuthStore: vi.fn(),
}));

vi.mock('@/store/useOnboardingStore', () => ({
  useOnboardingStore: vi.fn(),
}));

vi.mock('@/hooks/useSubjects', () => ({
  useCreateSubject: vi.fn(),
  useArchivedSubjects: vi.fn(),
  useRestoreSubject: vi.fn(),
}));

vi.mock('@/app/components/Home/Subjects/ColorPicker', () => ({
  ColorPicker: () => null,
}));

vi.mock('@/app/components/Home/Subjects/HabitSelector', () => ({
  HabitSelector: () => null,
}));

describe('AddSubjectDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(useAuthStore).mockReturnValue({
      user: { id: 'user-1', email: 'test@example.com' },
    } as any);

    vi.mocked(useOnboardingStore).mockReturnValue({
      hasSeenOnboarding: true,
      onboardingChoice: null,
      hasSeenConfetti: true,
    } as any);

    vi.mocked(useArchivedSubjects).mockReturnValue({
      data: [],
    } as any);

    vi.mocked(useRestoreSubject).mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    } as any);
  });

  it('clamps minute and second values to 59 while typing', () => {
    const mutate = vi.fn();
    vi.mocked(useCreateSubject).mockReturnValue({
      mutate,
      isPending: false,
    } as any);

    render(<AddSubjectDialog habits={[]} empty={false} />);

    fireEvent.click(screen.getByRole('button', { name: '+ Add Subject' }));

    const timeInputs = screen.getAllByPlaceholderText('00');
    const minutesInput = timeInputs[1] as HTMLInputElement;
    const secondsInput = timeInputs[2] as HTMLInputElement;

    fireEvent.change(minutesInput, { target: { value: '120' } });
    fireEvent.change(secondsInput, { target: { value: '68' } });

    expect(minutesInput.value).toBe('59');
    expect(secondsInput.value).toBe('59');
  });
});
