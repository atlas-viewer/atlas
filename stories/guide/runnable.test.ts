import { expect, test, vi } from 'vitest';
import { exampleDocument } from './runnable';
import { listings } from 'virtual:atlas-listings';

test('download includes the compiled viewer, original snippet and the local Met scan', async () => {
  const source = listings.image.JavaScript.map((part) => part.source).join('\n\n');
  const fetchImage = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['test'], { type: 'image/jpeg' }) }));
  vi.stubGlobal('fetch', fetchImage);
  try {
    const html = await exampleDocument('image/JavaScript', source, true);
    expect(fetchImage).toHaveBeenCalledOnce();
    expect(html).toContain(source);
    const script = html.split('<script type="module">')[1];
    expect(script).toContain('data:image/jpeg;base64,dGVzdA==');
    expect(script).not.toContain('images.metmuseum.org');
    expect(script).not.toContain('@atlas-viewer/atlas/standalone');
  } finally {
    vi.unstubAllGlobals();
  }
});
