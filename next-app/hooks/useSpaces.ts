import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import type { KanbanColumn, NewPageStart, Space, SpaceRefresh, SpaceView } from '@/types/space';

export type { Space };

export interface SpaceInput {
  name: string;
  icon?: string;
  view?: SpaceView;
  refresh?: SpaceRefresh;
  newPageStart?: NewPageStart;
}

export const useSpaces = () => {
  return useQuery<Space[]>({
    queryKey: ['spaces'],
    queryFn: async () => {
      const { data } = await api.get('/spaces');
      return data.data;
    },
    // Settings such as the refresh interval may have changed on another device
    staleTime: 0,
  });
};

export const useCreateSpace = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: SpaceInput) => {
      const { data } = await api.post('/spaces', payload);
      return data.data as Space;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['spaces'] }),
  });
};

export const useUpdateSpace = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<Space> & { id: number }) => {
      const { data } = await api.patch(`/spaces/${id}`, updates);
      return data.data as Space;
    },
    onSuccess: async (space, updates) => {
      // Changing the interval moves the contents to another page
      if (updates.refresh !== undefined) {
        await queryClient.invalidateQueries({ queryKey: ['spacePages', space.id] });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['textBoxes', space.id] }),
          queryClient.invalidateQueries({ queryKey: ['kanbanCards', space.id] }),
        ]);
      }
      await queryClient.invalidateQueries({ queryKey: ['spaces'] });
    },
  });
};

export const useSaveSpaceTemplate = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, pageId }: { id: number; pageId: number | null }) => {
      await api.put(`/spaces/${id}/template`, { pageId });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['spaces'] }),
  });
};

export const useUpdateColumns = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, columns }: { id: number; columns: KanbanColumn[] }) => {
      await api.put(`/spaces/${id}/columns`, { columns });
    },
    onMutate: async ({ id, columns }) => {
      await queryClient.cancelQueries({ queryKey: ['spaces'] });
      const previous = queryClient.getQueryData<Space[]>(['spaces']);
      queryClient.setQueryData<Space[]>(['spaces'], (old) =>
        old?.map((s) => (s.id === id ? { ...s, kanbanColumns: columns } : s)),
      );
      return { previous };
    },
    onError: (_error, _variables, context) =>
      queryClient.setQueryData(['spaces'], context?.previous),
    onSettled: (_data, _error, { id }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['spaces'] }),
        queryClient.invalidateQueries({ queryKey: ['kanbanCards', id] }),
      ]),
  });
};

export const useDeleteSpace = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/spaces/${id}`);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['spaces'] }),
  });
};

export const useReorderSpaces = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (spaces: { id: number; order: number }[]) => {
      await api.patch('/spaces/reorder', { spaces });
    },
    // Show the new order right away; the tab used to jump back until the server answered
    onMutate: async (updates) => {
      await queryClient.cancelQueries({ queryKey: ['spaces'] });
      const previous = queryClient.getQueryData<Space[]>(['spaces']);
      const order = new Map(updates.map((u) => [u.id, u.order]));
      queryClient.setQueryData<Space[]>(['spaces'], (old) =>
        old
          ?.map((s) => ({ ...s, order: order.get(s.id) ?? s.order }))
          .sort((a, b) => a.order - b.order),
      );
      return { previous };
    },
    onError: (_error, _updates, context) => queryClient.setQueryData(['spaces'], context?.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['spaces'] }),
  });
};
