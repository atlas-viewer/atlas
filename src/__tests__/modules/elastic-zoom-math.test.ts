import {
  logLerp,
  recenterAmount,
  resistedReleaseSpeed,
  resistScale,
  rubberBand,
  settleEase,
  stepMomentumAxis,
  stepRawScale,
  unresistScale,
  unrubberBand,
  WheelTail,
} from '../../modules/popmotion-controller/elastic-zoom-math';

describe('elastic zoom maths', () => {
  test('scales inside the limits are untouched', () => {
    for (const scale of [0.25, 0.5, 1]) expect(resistScale(scale, 0.25, 1, 2.2)).toBe(scale);
  });

  test('matches the Swift log-space resistance at both limits', () => {
    for (const raw of [0.1, 0.2, 2, 8]) {
      const limit = raw < 0.25 ? 0.25 : 1;
      const excess = Math.log(raw / limit);
      expect(resistScale(raw, 0.25, 1, 2.2)).toBeCloseTo(limit * Math.exp(excess / (1 + 2.2 * Math.abs(excess))), 12);
    }
  });

  test('is monotonic and never passes limit * exp(±1 / resistance)', () => {
    let previous = Infinity;
    for (let raw = 0.25; raw > 1e-8; raw /= 1.5) {
      const shown = resistScale(raw, 0.25, 1, 2.2);
      expect(shown).toBeLessThan(previous);
      expect(shown).toBeGreaterThan(0.25 * Math.exp(-1 / 2.2));
      previous = shown;
    }
    expect(resistScale(1e9, 0.25, 1, 2.2)).toBeLessThan(Math.exp(1 / 2.2));
  });

  test('unresisting recovers the requested scale', () => {
    for (const raw of [0.05, 0.24, 0.5, 1.01, 6]) {
      expect(unresistScale(resistScale(raw, 0.25, 1, 2.2), 0.25, 1, 2.2)).toBeCloseTo(raw, 9);
    }
    // A scale beyond anything resistance can show stays finite.
    expect(Number.isFinite(unresistScale(0.0001, 0.25, 1, 2.2))).toBe(true);
    expect(unresistScale(0.2, 0.25, 1, 0)).toBeCloseTo(0.2, 12);
  });

  test('wheel steps are resisted going out and 1:1 coming back', () => {
    let raw = 0.25;
    for (let i = 0; i < 10; i++) raw = stepRawScale(raw, 0.9, 0.25, 1, 2.2);
    const shown = resistScale(raw, 0.25, 1, 2.2);
    expect(shown).toBeGreaterThan(0.25 * 0.9 ** 10);
    const back = resistScale(stepRawScale(raw, 1 / 0.9, 0.25, 1, 2.2), 0.25, 1, 2.2);
    expect(back).toBeCloseTo(shown / 0.9, 12);
    // Crossing back into range is continuous.
    expect(stepRawScale(raw, 2, 0.25, 1, 2.2)).toBeCloseTo(shown * 2, 12);
  });

  test('wheel steps cannot wind the requested scale away without bound', () => {
    let raw = 0.25;
    for (let i = 0; i < 500; i++) raw = stepRawScale(raw, 0.9, 0.25, 1, 2.2);
    expect(raw).toBeCloseTo(0.25 * Math.exp(-3), 12);
  });

  test('rubber band approaches its reach and inverts', () => {
    expect(rubberBand(5, 0, 10, 100)).toBe(5);
    expect(rubberBand(-100, 0, 10, 100)).toBe(-50);
    expect(rubberBand(1e9, 0, 10, 100)).toBeLessThan(110);
    for (const value of [-200, -1, 3, 11, 250]) {
      expect(unrubberBand(rubberBand(value, 0, 10, 100), 0, 10, 100)).toBeCloseTo(value, 8);
    }
    expect(Number.isFinite(unrubberBand(10000, 0, 10, 100))).toBe(true);
  });

  test('recentring is a smoothstep over the range below fit', () => {
    expect(recenterAmount(1, 1, 0.18)).toBe(0);
    expect(recenterAmount(1.5, 1, 0.18)).toBe(0);
    expect(recenterAmount(0.999, 1, 0.18)).toBeLessThan(0.001);
    expect(recenterAmount(0.91, 1, 0.18)).toBeCloseTo(0.5, 12);
    expect(recenterAmount(0.82, 1, 0.18)).toBeCloseTo(1, 12);
    expect(recenterAmount(0.2, 1, 0.18)).toBe(1);
  });

  test('settle is an exponential ease-out landing exactly', () => {
    expect(settleEase(0)).toBe(0);
    expect(settleEase(0.1)).toBeCloseTo(0.5, 12);
    expect(settleEase(1)).toBe(1);
    expect(logLerp(1, 4, 0.5)).toBeCloseTo(2, 12);
  });

  test.each([60, 120])('edge spring returns without overshoot at %i Hz', (rate) => {
    let stretch = 80;
    let speed = 0;
    for (let frame = 0; frame < rate * 2; frame++) {
      const step = stepMomentumAxis(speed, stretch, 1 / rate, 0.24);
      stretch += step.travel;
      speed = step.speed;
      // Below a hundredth of a pixel the leftover speed simply decays.
      expect(stretch).toBeGreaterThan(-0.01);
      // Closed form of a critically damped spring, independent of frame rate.
      const t = (frame + 1) / rate;
      if (frame === rate / 4 - 1) expect(stretch).toBeCloseTo(80 * (1 + 9 * t) * Math.exp(-9 * t), 8);
    }
    expect(stretch).toBeLessThan(0.01);
  });

  test('release speed continues the slope of the rubber band', () => {
    expect(resistedReleaseSpeed(100, 0, 140)).toBe(100);
    expect(resistedReleaseSpeed(100, 70, 140)).toBe(25);
    expect(resistedReleaseSpeed(100, 500, 140)).toBe(0);
  });
});

describe('wheel inertial tail', () => {
  function feed(deltas: number[], gap = 16) {
    const tail = new WheelTail();
    deltas.forEach((delta, i) => tail.record(delta, i * gap));
    return tail;
  }

  test('recognises a dense decaying run', () => {
    expect(feed([60, 50, 41, 34, 28, 23, 19, 16, 13]).isDecaying()).toBe(true);
  });

  test('ignores notches, slow notches, steady and accelerating scrolling', () => {
    expect(feed([100, 100, 100, 100, 100, 100, 100, 100, 100]).isDecaying()).toBe(false);
    expect(feed([60, 50, 41, 34, 28, 23, 19, 16, 13], 90).isDecaying()).toBe(false);
    expect(feed([10, 11, 10, 12, 11, 10, 11, 12, 10]).isDecaying()).toBe(false);
    expect(feed([2, 4, 8, 14, 20, 28, 36, 44, 50]).isDecaying()).toBe(false);
  });

  test('swallows the rest of a tail until the user pushes again', () => {
    const deltas = [60, 50, 41, 34, 28, 23, 19, 16];
    const tail = feed(deltas);
    tail.swallow();
    const end = (deltas.length - 1) * 16;
    expect(tail.swallows(13, end + 16, 180)).toBe(true);
    // One merged event is not a new push.
    expect(tail.swallows(40, end + 32, 180)).toBe(true);
    expect(tail.swallows(10, end + 48, 180)).toBe(true);
    expect(tail.swallows(40, end + 64, 180)).toBe(true);
    expect(tail.swallows(60, end + 80, 180)).toBe(false);
  });

  test('a pause or a change of direction ends the tail', () => {
    for (const [delta, delay] of [[10, 400], [-10, 16]] as const) {
      const tail = feed([60, 50, 41, 34, 28, 23, 19, 16]);
      tail.swallow();
      expect(tail.swallows(delta, 7 * 16 + delay, 180)).toBe(false);
    }
  });
});
