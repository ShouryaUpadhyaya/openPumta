import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import type { Space, SpacePages } from '@/types/space';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

const MAX_TIMEOUT_MS = 2 ** 31 - 1;

const RETRY_MS = 15_000;

/** The period ended since `data` was fetched. (Fetched after it ended = this clock runs fast.) */
const hasEnded = (data: SpacePages | undefined, fetchedAt: number) => {
  if (!data?.nextRefreshAt) return false;
  const end = new Date(data.nextRefreshAt).getTime();
  return fetchedAt < end && end <= Date.now();
};

/**
 * Pages of a workspace, and which one is open. Refetches the moment the day/week/month ends, so
 * a workspace left open moves on by itself.
 */
export function useSpacePages(space: Space | undefined) {
  const viewedPageId = useWorkspaceStore((s) => s.viewedPageId);
  const spaceId = space?.id;

  const { data, dataUpdatedAt, isError, refetch } = useQuery<SpacePages>({
    queryKey: ['spacePages', spaceId],
    queryFn: async () => (await api.get(`/spaces/${spaceId}/pages`)).data.data,
    enabled: !!spaceId,
    staleTime: 0,
    refetchInterval: ({ state }) => {
      if (!state.data?.nextRefreshAt) return false;
      const left = new Date(state.data.nextRefreshAt).getTime() - Date.now();
      if (left <= 0) return RETRY_MS;
      return Math.min(left + 1000, MAX_TIMEOUT_MS);
    },
  });

  // Yesterday's list restored from the cache would open yesterday's page as if it were today's
  const pages = hasEnded(data, dataUpdatedAt) ? undefined : data;
  const viewed =
    viewedPageId === null ? undefined : pages?.pages.find((p) => p.id === viewedPageId);

  let pageId: number | null | undefined;
  if (viewed) pageId = viewed.id;
  else if (space && (space.refresh ?? 'NONE') === 'NONE') pageId = null;
  else pageId = pages?.currentPageId ?? undefined;

  return { pages, pageId, isViewingEarlier: !!viewed, isError, refetch };
}
