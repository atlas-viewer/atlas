// A navigator and several independently owned popups may share one containing block.
const hosts = new WeakMap<HTMLElement, { count: number; position: string }>();

export function positionHost(host: HTMLElement) {
  let entry = hosts.get(host);
  if (!entry) {
    const position = host.ownerDocument.defaultView?.getComputedStyle(host).position;
    if (position && position !== 'static') return () => {};
    entry = { count: 0, position: host.style.position };
    hosts.set(host, entry);
    host.style.position = 'relative';
  }
  entry.count++;
  return () => {
    if (--entry.count) return;
    if (host.style.position === 'relative') host.style.position = entry.position;
    hosts.delete(host);
  };
}
