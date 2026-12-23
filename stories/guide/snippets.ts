import prettier from 'prettier';
import type { Example } from './examples';

export function variants(story: Example) {
  const primary =
    'react' in story || story.code.startsWith('import ')
      ? story.code
      : `import { ${'imports' in story ? story.imports : 'atlas'} } from '@atlas-viewer/atlas/standalone'

const element = document.getElementById('viewer')
if (!element) throw new Error('Missing viewer element')
${story.code}`;
  const alternate = story.alternate;
  return 'react' in story ? { JSX: primary, JavaScript: alternate } : { JSX: alternate, JavaScript: primary };
}

export function prepare(source: string) {
  const formatted = prettier.format(source, {
    parser: 'babel-ts',
    printWidth: 96,
    singleQuote: true,
    trailingComma: 'es5',
  });
  const sections: { label?: string; source: string }[] = [];
  let label: string | undefined;
  let lines: string[] = [];
  function flush() {
    if (lines.some((line) => line.trim())) sections.push({ label, source: lines.join('\n').replace(/^\n+|\n+$/g, '') });
    lines = [];
  }
  for (const line of formatted.split('\n')) {
    const start = line.match(/^\s*\/\/\s*#region\s+(.+)/);
    if (start || /^\s*\/\/\s*#endregion/.test(line)) {
      flush();
      label = start?.[1];
    } else lines.push(line);
  }
  flush();
  return { sections, text: sections.map((part) => part.source).join('\n\n') + '\n' };
}
