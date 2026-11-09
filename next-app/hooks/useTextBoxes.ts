import { useCallback, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { TextBox, TextBoxLayout } from '@/types/space';

const patchCachedBox = (
  queryClient: QueryClient,
  spaceId: number,
  id: number,
  patch: Partial<TextBox>,
) =>
  queryClient.setQueriesData<TextBox[]>({ queryKey: ['textBoxes', spaceId] }, (old) =>
    old?.map((box) => (box.id === id ? { ...box, ...patch } : box)),
  );

/** `pageId` is null for a workspace that doesn't refresh, undefined while it isn't known yet */
export const useTextBoxes = (spaceId: number, pageId: number | null | undefined) => {
  return useQuery<TextBox[]>({
    queryKey: ['textBoxes', spaceId, pageId],
    queryFn: async () => {
      const { data } = await api.get(`/spaces/${spaceId}/textboxes`, { params: { pageId } });
      return data.data;
    },
    enabled: !!spaceId && pageId !== undefined,
    // The cache is restored from localStorage; editing a stale copy would overwrite newer notes
    staleTime: 0,
  });
};

export const useCreateTextBox = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      spaceId,
      pageId,
      layout,
      content,
    }: {
      spaceId: number;
      pageId: number | null;
      layout?: TextBoxLayout;
      content?: unknown[];
    }) => {
      const { data } = await api.post(`/spaces/${spaceId}/textboxes`, { pageId, layout, content });
      return data.data as TextBox;
    },
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['spacePages', variables.spaceId] });
      return queryClient.invalidateQueries({ queryKey: ['textBoxes', variables.spaceId] });
    },
  });
};

const LAYOUT_MUTATION = ['textBoxLayout'];

export const useUpdateTextBoxLayout = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: LAYOUT_MUTATION,
    mutationFn: async ({
      id,
      spaceId,
      layout,
    }: {
      id: number;
      spaceId: number;
      layout: TextBoxLayout;
    }) => {
      const { data } = await api.patch(`/spaces/${spaceId}/textboxes/${id}/layout`, { layout });
      return data.data as TextBox;
    },
    onMutate: async ({ id, spaceId, layout }) => {
      // Cancel any outgoing refetches to prevent them from overwriting our optimistic update
      await queryClient.cancelQueries({ queryKey: ['textBoxes', spaceId] });

      // Snapshot the previous value
      const previousTextBoxes = queryClient.getQueriesData<TextBox[]>({
        queryKey: ['textBoxes', spaceId],
      });

      // Optimistically update to the new value
      patchCachedBox(queryClient, spaceId, id, { layout });

      // Return a context with the previous data
      return { previousTextBoxes };
    },
    onError: (err, variables, context) => {
      // If the mutation fails, roll back to the previous value
      context?.previousTextBoxes.forEach(([key, boxes]) => queryClient.setQueryData(key, boxes));
    },
    onSettled: (data, error, variables) => {
      // Rearranging saves several boxes at once; refetch after the last one, or the boxes still
      // being saved jump back to their old place
      if (queryClient.isMutating({ mutationKey: LAYOUT_MUTATION }) > 1) return;
      queryClient.invalidateQueries({ queryKey: ['textBoxes', variables.spaceId] });
    },
  });
};

const AUTOSAVE_DELAY_MS = 500;
/** Browsers cap the body of a request that outlives its page at 64 KB */
const KEEPALIVE_LIMIT = 60_000;

/** Boxes deleted in this tab: a save still waiting for one of them must not be sent */
const deletedBoxes = new Set<number>();

/**
 * Debounced saving of a text box. Unsaved text is written out when the editor unmounts and when
 * the page is hidden or closed, and the cache is updated as each save starts, so reopening the
 * box never shows an older version.
 */
export const useAutosaveTextBox = (id: number, spaceId: number) => {
  const queryClient = useQueryClient();
  const pending = useRef<unknown[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(0);

  const flush = useCallback(
    async (pageIsClosing = false) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const content = pending.current;
      if (!content || deletedBoxes.has(id)) return;
      pending.current = null;

      const url = `/spaces/${spaceId}/textboxes/${id}/content`;
      const queryKey = ['textBoxes', spaceId];
      // A refetch already under way would bring the old text back
      void queryClient.cancelQueries({ queryKey });
      patchCachedBox(queryClient, spaceId, id, { content });

      inFlight.current++;
      try {
        const body = JSON.stringify({ content });
        if (pageIsClosing && new Blob([body]).size < KEEPALIVE_LIMIT) {
          const res = await fetch(`/api${url}`, {
            method: 'PATCH',
            keepalive: true,
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body,
          });
          if (!res.ok) throw new Error(`Saving failed (${res.status})`);
        } else {
          await api.patch(url, { content });
        }
      } catch {
        // Keep it as unsaved, so the next edit (or leaving the page) tries again
        pending.current ??= content;
      } finally {
        inFlight.current--;
      }
      if (!pending.current) await queryClient.invalidateQueries({ queryKey });
    },
    [id, spaceId, queryClient],
  );

  const save = useCallback(
    (content: unknown[]) => {
      pending.current = content;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
    },
    [flush],
  );

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush(true);
    };
    const onPageHide = () => void flush(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      void flush();
    };
  }, [flush]);

  const hasUnsavedChanges = useCallback(() => pending.current !== null || inFlight.current > 0, []);

  return { save, hasUnsavedChanges };
};

export const useDeleteTextBox = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, spaceId }: { id: number; spaceId: number }) => {
      deletedBoxes.add(id);
      await api.delete(`/spaces/${spaceId}/textboxes/${id}`);
    },
    onError: (_, { id }) => deletedBoxes.delete(id),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['spacePages', variables.spaceId] });
      return queryClient.invalidateQueries({ queryKey: ['textBoxes', variables.spaceId] });
    },
  });
};

export const useMoveTextBox = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      sourceSpaceId,
      targetSpaceId,
    }: {
      id: number;
      sourceSpaceId: number;
      targetSpaceId: number;
    }) => {
      const { data } = await api.patch(`/spaces/${sourceSpaceId}/textboxes/${id}/move`, {
        targetSpaceId,
      });
      return data.data as TextBox;
    },
    onSuccess: (_, variables) => {
      // Invalidate both source and target space caches
      for (const spaceId of [variables.sourceSpaceId, variables.targetSpaceId]) {
        queryClient.invalidateQueries({ queryKey: ['textBoxes', spaceId] });
        queryClient.invalidateQueries({ queryKey: ['spacePages', spaceId] });
      }
    },
  });
};
