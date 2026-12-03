/**
 * Compare Atlas's current zoom-out behaviour with the opt-in elastic zoom, on one image.
 * Switching swaps the controller on a live viewer, so the camera stays where it is.
 */
import {
  atlas,
  type AtlasViewer,
  defaultElasticZoomOptions,
  type ElasticZoomOptions,
  popmotionController,
} from '../../src/standalone';

const IMAGES = [
  ['Map, 6980 × 5160 (Digital Commonwealth)', 'https://iiif.digitalcommonwealth.org/iiif/2/commonwealth:b85162086/info.json'],
  ['Page, 5233 × 7200 (Princeton)', 'https://iiif.princeton.edu/iiif/2/pudl0001/4609321/s42/00000001/info.json'],
  ['Page, 4421 × 6812 (Getty)', 'https://media.getty.edu/iiif/image/60a98920-e396-475a-83d4-707012dddd82/info.json'],
  ['Photo, 4093 × 2743 (Bodleian)', 'https://iiif.bodleian.ox.ac.uk/iiif/image/5009dea1-d1ae-435d-a43d-453e3bad283f/info.json'],
] as const;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);

/** Read live by the controller, so sliders apply immediately. */
const elastic: ElasticZoomOptions = { ...defaultElasticZoomOptions, lockVerticalPanAtMinimum: true };
let mode: 'current' | 'elastic' = params.get('mode') === 'current' ? 'current' : 'elastic';
/** A runtime option, so it applies to both modes. `?visibility=0.5` sets it from the address bar. */
let visibility = Math.min(1, Math.max(0.1, Number(params.get('visibility') ?? 1) || 1));
/** Custom home positions, as fractions of the image: x, y, width, height. */
const HOMES: Record<string, [number, number, number, number]> = {
  whole: [0, 0, 1, 1],
  detail: [0.55, 0.45, 0.3, 0.3],
  half: [0, 0, 0.5, 1],
  margin: [-0.25, -0.25, 1.5, 1.5],
};
let homeName = HOMES[params.get('home') ?? ''] ? params.get('home')! : 'whole';
let viewer: AtlasViewer | undefined;
let loading: AbortController | undefined;

function applyMode() {
  $('mode-current').setAttribute('aria-pressed', String(mode === 'current'));
  $('mode-elastic').setAttribute('aria-pressed', String(mode === 'elastic'));
  $('tuning').toggleAttribute('disabled', mode === 'current');
  $('mode-label').textContent = mode === 'current' ? 'Current' : 'New';
  document.body.dataset.mode = mode;
  if (!viewer) return;
  const { runtime, canvas } = viewer;
  // Controller state does not survive a swap, so leave the camera inside its limits first.
  runtime.transitionManager.stopTransition();
  runtime.stopControllers();
  runtime.controllers.length = 0;
  runtime.controllers.push(
    popmotionController({
      // The same settings atlas() uses, so "Current" is exactly the shipped behaviour.
      minZoomFactor: 0.5,
      maxZoomFactor: 3,
      parentElement: canvas,
      elasticZoom: mode === 'elastic' ? elastic : false,
    })
  );
  runtime.startControllers();
  const [outside, limited] = runtime.constrainTarget(runtime.target);
  if (outside) runtime.transitionManager.applyTransition(limited, { duration: 250 });
  runtime.updateNextFrame();
}

async function open(url: string) {
  loading?.abort();
  loading = new AbortController();
  const signal = loading.signal;
  $('status').textContent = 'Loading image…';
  viewer?.destroy();
  viewer = undefined;
  try {
    const next = await atlas.iiif($('viewer'), url, { signal, background: '#111', label: 'Zoom demo image' });
    if (signal.aborted) return next.destroy();
    viewer = next;
    viewer.runtime.options.visibilityRatio = visibility;
    if (homeName !== 'whole') applyHome();
    (window as any).demo = { viewer, elastic, relativeScale };
    applyMode();
    $('status').textContent = '';
  } catch (error) {
    if (!signal.aborted) $('status').textContent = `Could not load that image: ${(error as Error).message}`;
  }
}

function relativeScale() {
  if (!viewer) return undefined;
  const { runtime } = viewer;
  const view = runtime.getRendererScreenPosition();
  const home = runtime.getHomeTarget();
  if (!view?.width || !home.width) return undefined;
  const fit = Math.min(view.width / home.width, view.height / home.height);
  const scale = runtime.getScaleFactor();
  return { value: scale / fit, max: runtime.getScaleLimits().maxScale / fit };
}

// Readout and a short history of scale relative to fit, to see the shape of each settle.
const history: number[] = [];
const graph = $<HTMLCanvasElement>('graph');
function readout() {
  requestAnimationFrame(readout);
  const relative = relativeScale();
  if (!relative) return;
  const { value, max } = relative;
  $('relative').textContent = `${value.toFixed(3)}×`;
  const state = value < 0.999 ? 'below fit' : value <= 1.001 ? 'at fit' : value > max * 1.001 ? 'past maximum' : 'zoomed in';
  $('state').textContent = `${state} · max ${max.toFixed(1)}×`;
  history.push(value);
  if (history.length > 240) history.shift();
  const ctx = graph.getContext('2d')!;
  const { width, height } = graph;
  ctx.clearRect(0, 0, width, height);
  // Log axis from half of fit to twice fit.
  const y = (v: number) => height / 2 - (Math.max(-1, Math.min(1, Math.log2(v))) * height) / 2;
  ctx.strokeStyle = '#666';
  ctx.beginPath();
  ctx.moveTo(0, y(1));
  ctx.lineTo(width, y(1));
  ctx.stroke();
  ctx.strokeStyle = '#6cf';
  ctx.lineWidth = 2;
  ctx.beginPath();
  history.forEach((v, i) => ctx[i ? 'lineTo' : 'moveTo']((i / 239) * width, y(v)));
  ctx.stroke();
  ctx.lineWidth = 1;
}

type Slider = 'resistance' | 'recenterRange' | 'settleDuration';
const SLIDERS: Array<[Slider, (v: number) => string]> = [
  ['resistance', (v) => v.toFixed(1)],
  ['recenterRange', (v) => `${Math.round(v * 100)}% below fit`],
  ['settleDuration', (v) => `${v} ms`],
];

function syncControls() {
  for (const [name, format] of SLIDERS) {
    const input = $<HTMLInputElement>(name);
    input.value = String(elastic[name]);
    $(`${name}-value`).textContent = format(elastic[name]!);
  }
  $<HTMLInputElement>('recenter').checked = !!elastic.recenter;
  $<HTMLInputElement>('lockVerticalPanAtMinimum').checked = !!elastic.lockVerticalPanAtMinimum;
  $<HTMLInputElement>('reducedMotion').checked = !!elastic.reducedMotion;
}

for (const [name, format] of SLIDERS) {
  $<HTMLInputElement>(name).addEventListener('input', (event) => {
    elastic[name] = Number((event.target as HTMLInputElement).value);
    $(`${name}-value`).textContent = format(elastic[name]!);
  });
}
for (const name of ['recenter', 'lockVerticalPanAtMinimum'] as const) {
  $<HTMLInputElement>(name).addEventListener('change', (e) => (elastic[name] = (e.target as HTMLInputElement).checked));
}
$<HTMLInputElement>('reducedMotion').addEventListener('change', (e) => {
  // Unchecked means "ask the system".
  elastic.reducedMotion = (e.target as HTMLInputElement).checked ? true : undefined;
});
function applyHome() {
  if (!viewer) return;
  const { runtime, world } = viewer;
  const [x, y, width, height] = HOMES[homeName];
  runtime.manualHomePosition = homeName !== 'whole';
  runtime.setHomePosition({ x: x * world.width, y: y * world.height, width: width * world.width, height: height * world.height });
  runtime.goHome();
}
const homeSelect = $<HTMLSelectElement>('home-position');
homeSelect.value = homeName;
homeSelect.addEventListener('change', () => {
  homeName = homeSelect.value;
  applyHome();
});

function showVisibility() {
  $<HTMLInputElement>('visibility').value = String(visibility);
  $('visibility-value').textContent = visibility.toFixed(2);
  $('vis-1').setAttribute('aria-pressed', String(visibility === 1));
  $('vis-half').setAttribute('aria-pressed', String(visibility === 0.5));
}
for (const [id, value] of [['vis-1', 1], ['vis-half', 0.5]] as const) {
  $(id).addEventListener('click', () => {
    visibility = value;
    if (viewer) viewer.runtime.options.visibilityRatio = visibility;
    showVisibility();
    viewer?.runtime.transitionManager.constrainBounds();
  });
}
$<HTMLInputElement>('visibility').addEventListener('input', (event) => {
  visibility = Number((event.target as HTMLInputElement).value);
  if (viewer) viewer.runtime.options.visibilityRatio = visibility;
  showVisibility();
});
// On letting go of the slider, bring the view inside the new bounds.
$('visibility').addEventListener('change', () => viewer?.runtime.transitionManager.constrainBounds());

$('reset').addEventListener('click', () => {
  Object.assign(elastic, defaultElasticZoomOptions, { lockVerticalPanAtMinimum: true, reducedMotion: undefined });
  syncControls();
});

for (const next of ['current', 'elastic'] as const) {
  $(`mode-${next}`).addEventListener('click', () => {
    mode = next;
    applyMode();
  });
}
$('zoom-in').addEventListener('click', () => viewer?.world.zoomIn());
$('zoom-out').addEventListener('click', () => viewer?.world.zoomOut());
$('home').addEventListener('click', () => viewer?.world.goHome());
$('rotate').addEventListener('click', () => viewer?.world.rotateBy(90));
$('toggle').addEventListener('click', () => {
  const collapsed = $('panel').classList.toggle('collapsed');
  $('toggle').textContent = collapsed ? 'Controls' : 'Hide';
  $('toggle').setAttribute('aria-expanded', String(!collapsed));
});
if (window.innerWidth < 600) $('toggle').click();

const select = $<HTMLSelectElement>('image');
for (const [label, url] of IMAGES) select.add(new Option(label, url));
const requested = params.get('image');
if (requested) select.add(new Option('From the address bar', requested, true, true));
select.addEventListener('change', () => open(select.value));
$('url-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const url = $<HTMLInputElement>('url').value.trim();
  if (url) open(url);
});

if (matchMedia('(prefers-reduced-motion: reduce)').matches) $('motion-note').hidden = false;
syncControls();
showVisibility();
applyMode();
readout();
open(select.value);
