import { Plane } from './geo';

/**
 * A camera standing behind and above the runner, looking ahead and down, like
 * a car game. Plane units are km with x east and y south; heights are metres.
 */
export type Camera = {
  /** The point the camera looks at: the runner. It lands on `anchor`. */
  readonly target: Plane;
  readonly targetElevationM: number;
  /** Which way is up the screen, in degrees from true north. */
  readonly headingDeg: number;
  /** How far the view looks down below the horizon: 90 is straight down. */
  readonly pitchDeg: number;
  /** From the camera to the target. */
  readonly distanceKm: number;
  /** Hills drawn taller than they are, so a climb shows. */
  readonly exaggeration: number;
  /** Screen units per unit of sideways spread at one unit of depth. */
  readonly focal: number;
  /** Where the target lands on the screen. */
  readonly anchor: { readonly x: number; readonly y: number };
};

export type Projected = { readonly x: number; readonly y: number; readonly depthKm: number };

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Closer than this the line would blow up across the screen. */
export const nearKm = 0.02;

/** Where a point of the ground lands on the screen, or null when it is behind or under the camera. */
export function toScreen(camera: Camera, point: Plane, elevationM: number): Projected | null {
  const heading = radians(camera.headingDeg);
  const pitch = radians(camera.pitchDeg);
  const dx = point.x - camera.target.x;
  const dy = point.y - camera.target.y;
  // North is -y, so "forward" along the heading is (sin h, -cos h) and "right" is (cos h, sin h).
  const right = dx * Math.cos(heading) + dy * Math.sin(heading);
  const forward = dx * Math.sin(heading) - dy * Math.cos(heading);
  const up = ((elevationM - camera.targetElevationM) * camera.exaggeration) / 1000;
  // From the camera, which sits distanceKm back along the view line.
  const ahead = forward + camera.distanceKm * Math.cos(pitch);
  const above = up - camera.distanceKm * Math.sin(pitch);
  const depthKm = ahead * Math.cos(pitch) - above * Math.sin(pitch);
  if (depthKm < nearKm) return null;
  const rise = ahead * Math.sin(pitch) + above * Math.cos(pitch);
  return {
    x: camera.anchor.x + (camera.focal * right) / depthKm,
    y: camera.anchor.y - (camera.focal * rise) / depthKm,
    depthKm,
  };
}
