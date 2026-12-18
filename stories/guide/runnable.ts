import { runners } from 'virtual:atlas-listings';
import { works } from './collection';

// Preview the same Met scans locally. Include them in the HTML download so it can be opened from disk.
const scans = {
  'as/original/DP130155.jpg': works.wave.url,
  'as/original/DP141042.jpg': works.print.url,
  'ep/original/DP259921.jpg': works.park.url,
  'ep/original/DP169568.jpg': works.venice.url,
  'ep/original/DP-13139-001.jpg': works.socrates.url,
};

async function embed(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Unable to include artwork');
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function exampleDocument(key: string, source: string, download = false) {
  let { default: script } = await runners[key]();
  if (key.startsWith('frodo/') || key.startsWith('middle-earth/'))
    script = script.replaceAll('./middle-earth/', new URL('./middle-earth/', location.href).href);
  for (const [path, asset] of Object.entries(scans)) {
    const remote = 'https://images.metmuseum.org/CRDImages/' + path;
    if (script.includes(remote))
      script = script.replaceAll(remote, download ? await embed(asset) : new URL(asset, location.href).href);
  }
  const escapeScript = (text: string) => text.replace(/<\/script/gi, '<\\/script');
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Atlas · ${key}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#edeee9;color:#172922;font:14px system-ui}
#viewer{height:calc(100dvh - 52px);min-height:300px;position:relative}
button,label,body>input{margin:6px 0 6px 8px;font:inherit;accent-color:#176956}
button{background:white;color:inherit;border:1px solid #cbd8d3;border-radius:6px;padding:7px 12px;cursor:pointer}
button:hover,button[aria-pressed=true]{background:#d9eee4}
</style>
<body><div id="viewer"></div>
<script type="text/plain" id="example-source">${escapeScript(source)}</script>
<script>function report(text){const p=document.createElement('p');p.textContent=text;document.body.prepend(p)}
addEventListener('error',e=>report(e.message));addEventListener('unhandledrejection',e=>report(String(e.reason)))</script>
<script type="module">${escapeScript(script)}</script></body></html>`;
}

export async function downloadExample(key: string, source: string) {
  const html = await exampleDocument(key, source, true);
  const link = document.createElement('a');
  link.download = 'atlas-' + key.replace('/', '-').toLowerCase() + '.html';
  link.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
