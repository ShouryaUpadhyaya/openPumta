export type CustomQuestion = { id: string; question: string; answer: string };

export type ReviewContent = {
  journal: string;
  customQuestions: CustomQuestion[];
  /** Checklist items, read by the checklist analytics on the stats page. */
  habits?: { text: string; checked: boolean }[];
};

type Block = {
  type?: string;
  props?: { checked?: boolean };
  content?: unknown;
  children?: unknown;
};

const inlineText = (content: unknown): string => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  // Links nest their text one level deeper
  return content.map((c) => (c?.text as string) ?? inlineText(c?.content)).join('');
};

/**
 * Reads a saved review (or template) in either format. Reviews from the old block editor are
 * an array of blocks; they become plain text, so they can be read and edited without loss.
 */
export function parseReviewContent(raw: unknown): ReviewContent {
  if (!raw || typeof raw !== 'object') return { journal: '', customQuestions: [] };
  if (!Array.isArray(raw)) {
    const content = raw as Partial<ReviewContent>;
    return {
      ...content,
      journal: content.journal || '',
      customQuestions: content.customQuestions || [],
    };
  }

  const lines: string[] = [];
  const habits: { text: string; checked: boolean }[] = [];
  const read = (blocks: Block[], indent: string) => {
    let number = 0;
    for (const block of blocks) {
      const text = inlineText(block.content);
      number = block.type === 'numberedListItem' ? number + 1 : 0;
      let prefix = '';
      if (block.type === 'checkListItem') {
        prefix = block.props?.checked ? '[x] ' : '[ ] ';
        if (text.trim()) habits.push({ text: text.trim(), checked: !!block.props?.checked });
      } else if (block.type === 'bulletListItem') prefix = '- ';
      else if (number) prefix = `${number}. `;
      lines.push(text ? indent + prefix + text : '');
      if (Array.isArray(block.children)) read(block.children, indent + '  ');
    }
  };
  read(raw, '');

  return {
    journal: lines.join('\n').trim(),
    customQuestions: [],
    ...(habits.length ? { habits } : {}),
  };
}
