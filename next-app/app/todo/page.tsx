'use client';

import React, { useEffect, useState, Suspense, useMemo } from 'react';
import { useSpaces, useCreateSpace } from '@/hooks/useSpaces';
import { SpaceNav } from './components/SpaceNav';
import WorkspaceCanvas from './components/WorkspaceCanvas';
import KanbanBoard from './components/KanbanBoard';
import { PageNav } from './components/PageNav';
import type { SpaceOptionValues } from './components/SpaceOptions';
import { useSpacePages } from '@/hooks/useSpacePages';
import { SpaceSettingsMenu } from './components/SpaceSettingsMenu';
import { CreateSpaceModal } from './components/CreateSpaceModal';

import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { useOnboardingStore } from '@/store/useOnboardingStore';
import { toast } from 'sonner';
import { LayoutDashboard, Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TodoSkeleton } from './components/TodoSkeleton';

function WorkspaceInner() {
  const { activeSpaceId, setActiveSpace } = useWorkspaceStore();
  const { data: spaces, isLoading: spacesLoading } = useSpaces();
  const createSpace = useCreateSpace();
  const { hasSeenOnboarding, onboardingChoice, hasSeenConfetti } = useOnboardingStore();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // Show strobe nudge right after onboarding, until confetti fires (all tasks done)
  const showNudge = onboardingChoice !== null && !hasSeenConfetti;

  // Separate active vs archived spaces
  const activeSpaces = useMemo(
    () => spaces?.filter((s) => !s.isArchived && !s.deleted) ?? [],
    [spaces],
  );
  const archivedSpaces = useMemo(
    () => spaces?.filter((s) => s.isArchived && !s.deleted) ?? [],
    [spaces],
  );

  // Auto-select first space when loaded, or when active space is no longer valid
  useEffect(() => {
    if (!spaces) return;
    const activeExists = spaces.some((s) => s.id === activeSpaceId && !s.deleted);
    if (!activeSpaceId || !activeExists) {
      const first = activeSpaces[0];
      setActiveSpace(first ? first.id : null);
    }
  }, [spaces, activeSpaceId, setActiveSpace, activeSpaces]);

  const handleCreateSpace = (name: string, icon: string, options: SpaceOptionValues) => {
    createSpace.mutate(
      { name, icon, ...options },
      {
        onSuccess: (space) => {
          setActiveSpace(space.id);
          setIsCreateModalOpen(false);
          toast.success(`"${name}" created`);
        },
        onError: () => toast.error('Failed to create workspace'),
      },
    );
  };

  // Active space object (may be archived — user can browse archived spaces)
  const activeSpace = spaces?.find((s) => s.id === activeSpaceId);
  const { pages, pageId, isError: pagesFailed, refetch: refetchPages } = useSpacePages(activeSpace);

  if (spacesLoading) {
    return <TodoSkeleton />;
  }

  // ── No spaces at all ─────────────────────────────────────────────────────────
  if (!spaces || (activeSpaces.length === 0 && archivedSpaces.length === 0)) {
    return (
      <>
        <div className="flex flex-col items-center justify-center h-full min-h-[60vh] gap-6 text-center px-4">
          <div className="p-5 rounded-2xl bg-primary/10 text-primary">
            <LayoutDashboard className="h-10 w-10" />
          </div>
          <div>
            <h2 className="text-xl font-bold mb-1">Create your first workspace</h2>
            <p className="text-sm text-muted-foreground max-w-xs">
              Workspaces are your canvas — think &quot;Daily Planner&quot;, &quot;Coding&quot;,
              &quot;Fitness&quot;.
            </p>
          </div>
          <button
            onClick={() => {
              if (!hasSeenOnboarding) return;
              setIsCreateModalOpen(true);
            }}
            className={`px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors shadow-lg shadow-primary/30${showNudge ? ' nudge-strobe' : ''}`}
            data-tour-highlight="add-space-btn"
          >
            + Create workspace
          </button>
        </div>

        <CreateSpaceModal
          key={isCreateModalOpen ? 'modal-open-no-spaces' : 'modal-closed-no-spaces'}
          open={isCreateModalOpen}
          onOpenChange={setIsCreateModalOpen}
          onCreateSpace={handleCreateSpace}
          isLoading={createSpace.isPending}
        />
      </>
    );
  }

  return (
    // Fill the viewport (minus the bottom nav below lg) so the canvas scrolls on its own and
    // the tiling layout knows how much room it has
    <div
      className="flex flex-col h-[calc(100dvh-5rem)] max-lg:landscape:h-[calc(100dvh-3rem)] lg:h-dvh"
      data-tour-highlight="workspace-page"
    >
      {/* ── Top bar ── */}
      <div className="flex flex-col border-b border-border/30 pb-3 pt-4 max-lg:landscape:pb-2 max-lg:landscape:pt-2 gap-3 max-lg:landscape:gap-1">
        {/* Space title row */}
        <div className="px-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            {activeSpace?.icon && (
              <span className="text-2xl leading-none shrink-0">{activeSpace.icon}</span>
            )}
            <h1 className="text-2xl max-lg:landscape:text-lg font-bold tracking-tight truncate">
              {activeSpace?.name ?? 'Workspace'}
              {activeSpace?.isArchived && (
                <span className="ml-2 text-xs font-normal text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-full">
                  Archived
                </span>
              )}
            </h1>
            {activeSpace && <SpaceSettingsMenu space={activeSpace} />}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeSpace && <PageNav space={activeSpace} pages={pages} pageId={pageId} />}
            {/* Quick-add workspace button in header */}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => setIsCreateModalOpen(true)}
              aria-label="Create new workspace"
              title="New workspace"
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <SpaceNav
          spaces={activeSpaces}
          archivedSpaces={archivedSpaces}
          onOpenCreateModal={() => setIsCreateModalOpen(true)}
        />
      </div>

      {/* ── Canvas ── */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {!activeSpace ? (
          <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">
            Select a workspace to get started
          </div>
        ) : pageId === undefined ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
            {pagesFailed ? (
              <>
                This workspace couldn&apos;t be loaded.
                <Button variant="outline" size="sm" onClick={() => refetchPages()}>
                  Try again
                </Button>
              </>
            ) : (
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            )}
          </div>
        ) : activeSpace.view === 'KANBAN' ? (
          <KanbanBoard key={`${activeSpace.id}-${pageId}`} space={activeSpace} pageId={pageId} />
        ) : (
          <WorkspaceCanvas key={`${activeSpace.id}-${pageId}`} pageId={pageId} />
        )}
      </div>

      {/* ── Create Space Modal ── */}
      <CreateSpaceModal
        key={isCreateModalOpen ? 'modal-open' : 'modal-closed'}
        open={isCreateModalOpen}
        onOpenChange={setIsCreateModalOpen}
        onCreateSpace={handleCreateSpace}
        isLoading={createSpace.isPending}
      />
    </div>
  );
}

export default function TodoPage() {
  return (
    <Suspense fallback={<TodoSkeleton />}>
      <WorkspaceInner />
    </Suspense>
  );
}
