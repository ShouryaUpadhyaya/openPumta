import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { Habit } from './useHabits';

export interface SubjectLog {
  id: number;
  startedAt: string;
  endedAt?: string;
  duration?: number;
  durationSecs?: number;
  subjectId: number;
}

export interface Subject {
  id: number;
  name: string;
  userId: number;
  subjectLogs?: SubjectLog[];
  workSecs?: number;
  goalWorkSecs?: number;
  color?: string;
  habits?: Habit[];
  deleted?: boolean;
  isDeleted?: boolean;
  deletedAt?: string | null;
  _count?: { subjectLogs: number };
}

import { useAuthStore } from '@/store/useAuthStore';
import { useTimerStore } from '@/store/useTimerStore';
import { getStartOfDay, getEndOfDay } from '@/lib/dateUtils';
import { useDayStart } from './useToday';

export const useSubjects = () => {
  const { user, loading: authLoading } = useAuthStore();
  const startOfDayOffset = user?.startOfDay || '00:00';

  const from = useDayStart();
  const to = getEndOfDay(startOfDayOffset, from);

  return useQuery<Subject[]>({
    queryKey: ['subjects', from.toISOString()],
    queryFn: async () => {
      const { data } = await api.get(
        `/subject/stats?from=${from.toISOString()}&to=${to.toISOString()}`,
      );
      return data.data;
    },
    enabled: !authLoading,
  });
};

export const useCreateSubject = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (newSubject: {
      name: string;
      goalWorkSecs?: number;
      color?: string;
      habits?: number[];
    }) => {
      const { data } = await api.post('/subject', newSubject);
      return data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['habits'] });
      queryClient.invalidateQueries({ queryKey: ['habitDashboard'] });
    },
  });
};

export const useUpdateSubject = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      name,
      goalWorkSecs,
      color,
      habits,
    }: {
      id: number;
      name?: string;
      goalWorkSecs?: number;
      color: string;
      habits?: number[];
    }) => {
      const { data } = await api.patch(`/subject/updateSubjectName/${id}`, {
        name,
        goalWorkSecs,
        color,
        habits,
      });
      return data.data; // ApiResponse.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['habits'] });
      queryClient.invalidateQueries({ queryKey: ['habitDashboard'] });
    },
  });
};

export const useDeleteSubject = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      // The server refuses to end the session of an archived subject, so end it first
      await useTimerStore.getState().dropSubject(id);
      const { data } = await api.delete(`/subject/${id}`);
      return data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
    },
  });
};

export const useSubjectTimer = () => {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const startOfDayOffset = user?.startOfDay || '00:00';

  const startTimer = useMutation({
    mutationFn: async (subjectId: number) => {
      const { data } = await api.patch(`/subject/${subjectId}/startTimer`);
      return data.data; // ApiResponse.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['habits'] });
      queryClient.invalidateQueries({ queryKey: ['habitDashboard'] });
      queryClient.invalidateQueries({ queryKey: ['habitsWithLogs'] });
    },
  });

  const endTimer = useMutation({
    mutationFn: async (subjectId: number) => {
      const from = getStartOfDay(startOfDayOffset);
      const to = getEndOfDay(startOfDayOffset);
      const { data } = await api.patch(`/subject/${subjectId}/endTimer`, {
        from: from.toISOString(),
        to: to.toISOString(),
      });
      return data.data; // ApiResponse.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['habits'] });
      queryClient.invalidateQueries({ queryKey: ['habitDashboard'] });
      queryClient.invalidateQueries({ queryKey: ['habitsWithLogs'] });
    },
  });

  return { startTimer, endTimer };
};

export const useSubjectLogs = (subjectId: number) => {
  return useQuery<SubjectLog[]>({
    queryKey: ['subjectLogs', subjectId],
    queryFn: async () => {
      const { data } = await api.get(`/subject/${subjectId}/logs`);
      return data.data; // ApiResponse.data
    },
    enabled: !!subjectId,
  });
};

export const useUpdateSubjectLog = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      subjectId,
      logId,
      startedAt,
      endedAt,
    }: {
      subjectId: number;
      logId: number;
      startedAt?: string;
      endedAt?: string | null;
    }) => {
      const { data } = await api.patch(`/subject/${subjectId}/logs/${logId}`, {
        startedAt,
        endedAt,
      });
      return data.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['subjectLogs', variables.subjectId] });
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['subjectsWithLogs21'] });
      queryClient.invalidateQueries({ queryKey: ['dashboardStats'] });
      queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
};

export const useDeleteSubjectLog = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ subjectId, logId }: { subjectId: number; logId: number }) => {
      const { data } = await api.delete(`/subject/${subjectId}/logs/${logId}`);
      return data.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['subjectLogs', variables.subjectId] });
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['subjectsWithLogs21'] });
      queryClient.invalidateQueries({ queryKey: ['dashboardStats'] });
      queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
};

export const useArchivedSubjects = () => {
  return useQuery<Subject[]>({
    queryKey: ['archivedSubjects'],
    queryFn: async () => {
      const { data } = await api.get('/subject/archived');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return data.data as any[];
    },
  });
};

export const useRestoreSubject = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      const { data } = await api.patch(`/subject/${id}/restore`);
      return data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['archivedSubjects'] });
      queryClient.invalidateQueries({ queryKey: ['subjectsWithLogs21'] });
      queryClient.invalidateQueries({ queryKey: ['dashboardStats'] });
    },
  });
};
