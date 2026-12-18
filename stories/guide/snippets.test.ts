import { expect, test } from 'vitest';
import { examples } from './examples';
import { prepare, variants } from './snippets';

test.each(examples.map((story) => [story.id, story] as const))(
  '%s offers a complete, formatted example for each tab',
  (_, story) => {
    const sources = variants(story);
    for (const source of [sources.JSX, sources.JavaScript]) {
      expect(source).toBeTruthy();
      const { text, sections } = prepare(source!);
      expect(text).toContain('@atlas-viewer/atlas');
      expect(text).not.toContain('#region');
      expect(text).not.toContain('#endregion');
      expect(sections.filter((section) => section.label)).toHaveLength(source!.match(/#region /g)?.length ?? 0);
      expect(prepare(text).text).toEqual(text);
    }
  }
);
