// Evaluated by Vite in Node. Only the formatted sections are sent to the browser.
import { examples } from './examples';
import { prepare, variants } from './snippets';

export const listings = Object.fromEntries(
  examples.map((story) => {
    const { JSX, JavaScript } = variants(story);
    return [story.id, { JSX: prepare(JSX).sections, JavaScript: prepare(JavaScript).sections }];
  })
);
