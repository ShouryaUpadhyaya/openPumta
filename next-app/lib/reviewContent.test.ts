import { describe, expect, it } from 'vitest';
import { parseReviewContent } from './reviewContent';

const block = (type: string, text: string, props = {}, children: unknown[] = []) => ({
  type,
  props,
  content: [{ type: 'text', text, styles: {} }],
  children,
});

describe('parseReviewContent', () => {
  it('turns an old block-editor review into text, keeping the checklist', () => {
    const parsed = parseReviewContent([
      block('heading', 'Wins'),
      block('numberedListItem', 'one'),
      block('numberedListItem', 'two'),
      block('bulletListItem', 'outer', {}, [block('bulletListItem', 'inner')]),
      block('checkListItem', 'Read', { checked: true }),
      block('checkListItem', 'Run', { checked: false }),
      { type: 'paragraph', content: [], children: [] },
    ]);
    expect(parsed.journal).toBe('Wins\n1. one\n2. two\n- outer\n  - inner\n[x] Read\n[ ] Run');
    expect(parsed.habits).toEqual([
      { text: 'Read', checked: true },
      { text: 'Run', checked: false },
    ]);
  });

  it('keeps every field of the current format and copes with empty reviews', () => {
    const habits = [{ text: 'Read', checked: true }];
    expect(parseReviewContent({ journal: 'hi', habits })).toEqual({
      journal: 'hi',
      customQuestions: [],
      habits,
    });
    expect(parseReviewContent(null)).toEqual({ journal: '', customQuestions: [] });
  });
});
