'use client';

import { useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/mantine';
import '@blocknote/core/fonts/inter.css';
import '@blocknote/mantine/style.css';
import { useCallback, memo, useEffect, useRef } from 'react';
import isEqual from 'lodash/isEqual';
import { useAutosaveTextBox } from '@/hooks/useTextBoxes';

function BlockEditor({
  initialContent,
  textBoxId,
  spaceId,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialContent: any[];
  textBoxId: number;
  spaceId: number;
}) {
  const editor = useCreateBlockNote({
    initialContent: initialContent.length > 0 ? initialContent : undefined,
  });
  const { save, hasUnsavedChanges } = useAutosaveTextBox(textBoxId, spaceId);

  // The editor only reads initialContent once, and that is often an old cached copy. When newer
  // content arrives (refetch, another device), show it, unless there are edits still to save.
  const syncedContent = useRef(initialContent);
  const isSyncing = useRef(false);
  useEffect(() => {
    if (isEqual(initialContent, syncedContent.current)) return;
    if (hasUnsavedChanges()) return;
    syncedContent.current = initialContent;
    // Through JSON, as the server stored it: it drops the undefined props the editor keeps
    if (isEqual(initialContent, JSON.parse(JSON.stringify(editor.document)))) return;
    isSyncing.current = true;
    editor.replaceBlocks(
      editor.document,
      initialContent.length > 0 ? initialContent : [{ type: 'paragraph' }],
    );
    isSyncing.current = false;
  }, [initialContent, editor, hasUnsavedChanges]);

  const onChange = useCallback(() => {
    if (!isSyncing.current) save(editor.document);
  }, [editor, save]);

  return (
    // Override BlockNote's hardcoded background — let the parent bg-card show through, and force wrapping.
    // Below md, shrink BlockNote's 54px side gutters (its hover side menu isn't usable on touch).
    <div className="w-full max-w-full [&_.bn-editor]:!bg-transparent [&_.bn-container]:!bg-transparent [&_.bn-mantine]:!bg-transparent [&_.bn-editor]:break-words [&_.bn-block-content]:break-words max-md:[&_.bn-editor]:!px-3 overflow-hidden">
      <BlockNoteView editor={editor} onChange={onChange} theme="dark" />
    </div>
  );
}

export default memo(BlockEditor);
