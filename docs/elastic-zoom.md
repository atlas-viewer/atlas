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

- Past either scale limit, the shown scale is `limit * exp(excess / (1 + resistance * |excess|))`, where `excess`
  is the log of the requested scale over the limit.
- Below fit, content eases back to centre (smoothstep over `recenterRange`). "Fit" is the home view, including
  `homePaddingPx`. Recentring applies when `maxUnderZoom` is 1.
- Letting go settles to fit or to the maximum: exponential ease-out over `settleDuration`, log-space scale.
- Touch and mouse drags rubber band past edges; a flick glides and springs back.
- Wheel and trackpad input stays hard against the edges and is elastic only in scale.

## End of input

| Input | Release |
| --- | --- |
| Touch | Fingers lift. A finger left after a pinch becomes a drag once it moves 12 px. |
| Safari trackpad pinch | `gestureend` |
| Wheel, ctrl+wheel pinch | `wheelReleaseDelay` (180 ms) without events |
| Inertial trackpad scroll | Earlier: once past a limit, a dense, shrinking run of deltas is treated as the tail and ignored |

A browser sends nothing while fingers rest still on a trackpad, so in Chrome and Firefox a pinch held motionless past
a limit settles after the quiet period. Continuing the pinch picks up from there without a jump. Likewise a scroll
that is deliberately slowed past a limit can be mistaken for an inertial tail; speeding up again resumes it.

## Options

| Option | Default | |
| --- | --- | --- |
| `resistance` | 2.2 | Higher is firmer. |
| `recenter` | `true` | |
| `recenterRange` | 0.18 | Fraction below fit. |
| `settleDuration` | 250 | ms |
| `wheelReleaseDelay` | 180 | ms |
| `pinchWheelSensitivity` | 0.01 | Log scale per pixel of ctrl+wheel. |
| `lockVerticalPanAtMinimum` | `false` | |
| `edgeResistance` | 0.35 | Rubber band reach as a fraction of the view. |
| `reducedMotion` | media query | |

With reduced motion, wheels stop at the limits, there is no glide or momentum, and a stretched touch gesture snaps
back on release.

## Not covered

- The `pdf-scroll-zone` controller turns it off.
- Zoom buttons, double click and double tap keep their existing animations and stop hard at the limits.
- The horizontal overscroll report used by the Swift reader for paging is not ported.
