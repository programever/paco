import { describe, expect, it } from 'vitest';

import { Camera, toScreen } from '../src/core/camera';

const camera = (headingDeg: number): Camera => ({
  target: { x: 0, y: 0 },
  targetElevationM: 100,
  headingDeg,
  pitchDeg: 35,
  distanceKm: 0.4,
  exaggeration: 1.5,
  focal: 280,
  anchor: { x: 160, y: 300 },
});

const north = { x: 0, y: -0.3 };
const east = { x: 0.3, y: 0 };

describe('camera', () => {
  it('puts the runner on the anchor', () => {
    const s = toScreen(camera(0), { x: 0, y: 0 }, 100)!;
    expect(s.x).toBeCloseTo(160, 6);
    expect(s.y).toBeCloseTo(300, 6);
    expect(s.depthKm).toBeCloseTo(0.4, 6);
  });

  it('draws what lies ahead higher up the screen and further away', () => {
    const s = toScreen(camera(0), north, 100)!;
    expect(s.x).toBeCloseTo(160, 6);
    expect(s.y).toBeLessThan(300);
    expect(s.depthKm).toBeGreaterThan(0.4);
  });

  it('turns with the heading: facing east, east is ahead and north is on the left', () => {
    const ahead = toScreen(camera(90), east, 100)!;
    expect(ahead.x).toBeCloseTo(160, 6);
    expect(ahead.y).toBeLessThan(300);
    expect(toScreen(camera(90), north, 100)!.x).toBeLessThan(160);
    expect(toScreen(camera(0), east, 100)!.x).toBeGreaterThan(160);
  });

  it('lifts higher ground up the screen', () => {
    const flat = toScreen(camera(0), north, 100)!;
    const hill = toScreen(camera(0), north, 200)!;
    expect(hill.y).toBeLessThan(flat.y);
  });

  it('drops what is behind the camera', () => {
    expect(toScreen(camera(0), { x: 0, y: 2 }, 100)).toBeNull();
  });
});
