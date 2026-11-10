import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import type { KanbanCard } from '@/types/space';

/** Cards of one page of a workspace; `pageId` works as in useTextBoxes */
export const useKanbanCards = (spaceId: number, pageId: number | null | undefined) =>
  useQuery<KanbanCard[]>({
    queryKey: ['kanbanCards', spaceId, pageId],
    queryFn: async () =>
      (await api.get(`/spaces/${spaceId}/cards`, { params: { pageId } })).data.data,
    enabled: pageId !== undefined,
    staleTime: 0,
  });

const CARD_MUTATION = ['kanbanCard'];

/**
 * Create, edit, move and delete cards. Changes show at once and are undone if saving fails;
 * the board refetches only after the last pending change, so quick moves don't flicker.
 */
export function useCardMutations(spaceId: number, pageId: number | null) {
  const queryClient = useQueryClient();
  const queryKey = ['kanbanCards', spaceId, pageId];

  const optimistic = <T>(apply: (cards: KanbanCard[], variables: T) => KanbanCard[]) => ({
    mutationKey: CARD_MUTATION,
    onMutate: async (variables: T) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<KanbanCard[]>(queryKey);
      queryClient.setQueryData<KanbanCard[]>(queryKey, (old) => old && apply(old, variables));
      return { previous };
    },
    onError: (_error: unknown, _variables: T, context?: { previous?: KanbanCard[] }) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: CARD_MUTATION }) > 1) return;
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ['spacePages', spaceId] });
    },
  });

  const create = useMutation({
    mutationKey: CARD_MUTATION,
    mutationFn: async (card: { title: string; columnId: string }) =>
      (await api.post(`/spaces/${spaceId}/cards`, { ...card, pageId })).data.data as KanbanCard,
    onSuccess: (card) =>
      queryClient.setQueryData<KanbanCard[]>(queryKey, (old) => old && [...old, card]),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['spacePages', spaceId] }),
  });

  const update = useMutation({
    mutationFn: async ({ id, ...changes }: { id: number; title: string; description: string }) => {
      await api.patch(`/spaces/${spaceId}/cards/${id}`, changes);
    },
    ...optimistic<{ id: number; title: string; description: string }>((cards, { id, ...changes }) =>
      cards.map((c) => (c.id === id ? { ...c, ...changes } : c)),
    ),
  });

  /** `cardIds`: the column's cards from top to bottom after the move, including this one */
  const move = useMutation({
    mutationFn: async ({ id, ...to }: { id: number; columnId: string; cardIds: number[] }) => {
      await api.patch(`/spaces/${spaceId}/cards/${id}/move`, to);
    },
    ...optimistic<{ id: number; columnId: string; cardIds: number[] }>(
      (cards, { id, columnId, cardIds }) =>
        cards.map((c) => {
          const order = cardIds.indexOf(c.id);
          return order === -1 ? c : { ...c, order, columnId: c.id === id ? columnId : c.columnId };
        }),
    ),
  });

  const remove = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/spaces/${spaceId}/cards/${id}`);
    },
    ...optimistic<number>((cards, id) => cards.filter((c) => c.id !== id)),
  });

  return { create, update, move, remove };
}
