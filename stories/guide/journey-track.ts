import type { middleEarth } from './middle-earth';

type Manifest = ReturnType<typeof middleEarth>['manifest'];
export function readJourney(manifest: Manifest) {
  const canvas = manifest.items[0];
  const points: { x: number; y: number; film: number; hold: number; duration: number }[] = [];
  const stops: { name: string; note: string; film: number; index: number }[] = [];
  const films = manifest.structures.map((range, film) => {
    const page = canvas.annotations[film];
    const route = page.items.find((a) => typeof a.target !== 'string');
    if (!route || typeof route.target === 'string') throw new Error('Missing route');
    // Read only coordinates, never inject selector markup into the page.
    const path = new DOMParser()
      .parseFromString(route.target.selector.value, 'image/svg+xml')
      .querySelector('polyline')
      ?.getAttribute('points');
    if (!path) throw new Error('Missing polyline');
    const start = points.length;
    for (const pair of path.trim().split(/\s+/)) {
      const [x, y] = pair.split(',').map(Number);
      const previous = points[points.length - 1];
      const duration = previous ? Math.max(400, Math.hypot(x - previous.x, y - previous.y) * 1.65) : 0;
      const annotation = page.items.find((a) => {
        if (typeof a.target !== 'string' || !range.items.some((item) => item.id === a.target)) return false;
        const [left, top, w, h] = a.target.split('#xywh=')[1].split(',').map(Number);
        return x === left + w / 2 && y === top + h / 2;
      });
      if (annotation && 'body' in annotation)
        stops.push({ index: points.length, film, name: annotation.label.en[0], note: annotation.body.value });
      points.push({ x, y, film, duration, hold: annotation ? 2800 : 0 });
    }
    return { title: range.label.en[0], start, end: points.length, path: points.slice(start) };
  });
  let active = 0;
  const chapters = points.map(({ x, y, film, duration, hold }, index) => {
    if (stops[active + 1]?.index === index) active++;
    return {
      region: { x: x - 1500, y: y - 950, width: 3000, height: 1900 },
      duration,
      hold,
      id: stops[active].index === index ? stops[active].name : undefined,
      data: { active, film },
    };
  });
  return { films, points, stops, chapters, service: canvas.items[0].items[0].body.service[0].id };
}
