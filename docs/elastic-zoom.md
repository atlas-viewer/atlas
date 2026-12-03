# Elastic zoom

An opt-in behaviour for the popmotion controller, ported from the Swift Atlas viewer. Nothing changes unless it is
turned on.

```ts
atlas.iiif(element, url, { controllerConfig: { elasticZoom: true } });

// Or tune it. The object is read live.
atlas.iiif(element, url, { controllerConfig: { elasticZoom: { resistance: 3, lockVerticalPanAtMinimum: true } } });
```

React presets take the same `controllerConfig`. Run `pnpm demo:zoom` to compare it with the default behaviour.

## Behaviour

Wheel, trackpad and mouse keep the controller's usual curves, momentum and hard limits. Zooming never passes fit or
the maximum. The one change:

- Zooming in is identical to the default controller. Zooming out is too while the content still fills the view: the
  point under the cursor stays there until an edge arrives. Each axis is decided separately.
- Once the content no longer fills the view along an axis, that axis follows the path that zooming in from fit, with
  the cursor where it is now, would take. So in and out over one spot retrace each other, ending centred at fit.
  Any distance still off that path shrinks evenly with the scale. "Fit" is the home view, including `homePaddingPx`.
- With a `visibilityRatio` below 1, content can sit further off, so joining the path starts that much sooner.
- Safari on macOS reports a trackpad pinch as gesture events, which the default controller ignores. With this option
  the pinch zooms the viewer, with the same limits and centring.

Touch is elastic:

- Past either scale limit, the shown scale is `limit * exp(excess / (1 + resistance * |excess|))`, where `excess`
  is the log of the requested scale over the limit.
- Below fit, content eases back to centre (smoothstep over `recenterRange`).
- Letting go settles to fit or to the maximum: exponential ease-out over `settleDuration`, log-space scale.
- Drags rubber band past edges; a flick glides and springs back. A finger left after a pinch becomes a drag once it
  moves 12 px.

Recentring applies when `maxUnderZoom` is 1.

With a custom home position, "fit" above means the furthest out of the home view and the whole world: a home which
frames a detail can still be zoomed out from, and a home with a margin around the world is where zooming out rests.
Going home still goes to the custom position.

On resize, a view resting at home or fully zoomed out stays there, and no view is left further out than the minimum.
A zoomed view is resized as without this option.

A `visibilityRatio` below 1 is respected while panning, by finger or mouse. Zooming out to fit still brings the content
back to centre, and a large correction is eased over 350 ms rather than taken in one wheel step.

## Options

| Option | Default | Applies to | |
| --- | --- | --- | --- |
| `recenter` | `true` | all | |
| `resistance` | 2.2 | touch | Higher is firmer. |
| `recenterRange` | 0.18 | touch | Fraction below fit. |
| `settleDuration` | 250 | touch | ms |
| `lockVerticalPanAtMinimum` | `false` | touch | |
| `edgeResistance` | 0.35 | touch | Rubber band reach as a fraction of the view. |
| `reducedMotion` | media query | touch | |

With reduced motion there is no glide or momentum from a finger, and a stretched touch gesture snaps back on release.

## Not covered

- The `pdf-scroll-zone` controller turns it off.
- Zoom buttons, double click and double tap keep their existing animations and stop hard at the limits.
- The horizontal overscroll report used by the Swift reader for paging is not ported.
