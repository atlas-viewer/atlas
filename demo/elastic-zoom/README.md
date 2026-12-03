# Elastic zoom demo

Compares the shipped zoom-out behaviour with the opt-in `elasticZoom` controller option on a large IIIF image.
It needs Node 20.19 or newer (CI uses 24; `.nvmrc` still says 18, which is too old) and a network connection for the
image.

```sh
pnpm install
pnpm demo:zoom
```

Vite prints a `Local:` address (normally <http://localhost:5199/>) and one or more `Network:` addresses.

**On a phone:** join the same Wi-Fi network as the computer and open the `Network:` address, for example
`http://192.168.1.20:5199/`. If it does not load, allow incoming connections for `node` in the macOS firewall, and
check the network does not isolate clients from each other. Stop the server with Ctrl+C when finished: while it runs,
anyone on that network can reach it.

**Without a server:** `pnpm demo:zoom:build` writes `demo/elastic-zoom/dist/elastic-zoom.html`, which opens from disk.

The top of the panel switches the visibility ratio between 1 and 0.5 and picks a home position; both apply to both
modes. A home which falls outside the pan limits, such as the left half, is pushed back inside them by the library's
usual constraints.

Query parameters: `?home=detail` (or `half`, `margin`) sets a custom home position, `?visibility=0.5` sets the visibility ratio (also a slider, applied to both modes: below 1, content
can be dragged partly out of view), `?mode=current` starts on the current behaviour, `?image=<info.json URL>` opens another image.

## What to try

| Input | Try | New behaviour |
| --- | --- | --- |
| Mouse wheel, trackpad scroll or pinch | Zoom in on a corner, then out without moving; try again moving first | Usual curve and hard stop; out retraces in, and ends centred at fit |
| Mouse drag | Drag and flick | Same as current |
| Touch | Pinch out past fit, lift both | Resists, eases to centre, settles to fit |
| Touch | Pinch, lift one finger, keep dragging | Zoom settles while the remaining finger drags |
| Touch drag | Pull past an edge, flick | Rubber band, spring back, momentum |

Switching mode swaps the controller on the live viewer, so you can compare from the same camera.
The demo turns `lockVerticalPanAtMinimum` on, as the Theseus reader does; the library default is off.
