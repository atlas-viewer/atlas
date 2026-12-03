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

Query parameters: `?mode=current` starts on the current behaviour, `?image=<info.json URL>` opens another image.

## What to try

| Input | Try | Elastic behaviour |
| --- | --- | --- |
| Mouse wheel | Notch out past fit, stop | Resists, eases to centre, settles after the quiet period |
| Mouse wheel | Notch in past maximum | Resists, settles about the cursor |
| Trackpad pinch | Pinch out past fit, lift | Same, using the quiet period (Safari reports the lift itself) |
| Trackpad scroll | Flick out past fit | The inertial tail is cut short instead of holding the stretch |
| Touch | Pinch out, lift both | Settles to fit |
| Touch | Pinch, lift one finger, keep dragging | Zoom settles while the remaining finger drags |
| Drag | Pull past an edge, flick | Rubber band, spring back, momentum |

Switching mode swaps the controller on the live viewer, so you can compare from the same camera.
The demo turns `lockVerticalPanAtMinimum` on, as the Theseus reader does; the library default is off.
