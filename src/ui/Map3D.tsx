import { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Polygon, Rect, Stop, Text as SvgText } from 'react-native-svg';

import { Camera, Projected, toScreen } from '../core/camera';
import { bearing, LatLon, Plane, planeDistanceKm, project } from '../core/geo';
import { Race } from '../core/race';
import { atKm, Point } from '../core/route';
import { arrowsAlong, You } from './CourseMap';
import { legendColour, loopsHome, markOf } from './legend';
import { colors, kmValue, mono } from './theme';
import { useHeading } from './WayArrow';

/** The map draws in these units; the screen scales them to its width. */
const width = 320;
const height = 400;
/** The runner sits low on the screen, so most of it shows the way ahead. */
const anchor = { x: width / 2, y: height * 0.72 };
/** About 60 degrees of view from side to side. */
const focal = width / 2 / Math.tan((30 * Math.PI) / 180);
/** Hills drawn half again as tall as they are: a climb must catch the eye. */
const exaggeration = 1.5;

const distanceLimits = { min: 0.12, max: 3 };
const pitchLimits = { min: 15, max: 85 };

type Props = {
  race: Race;
  reachedKm: number;
  /** Where on the route the runner stands, for their height. */
  hereKm: number;
  aheadKm: number;
  you: You;
  lost: boolean;
  uncertain: boolean;
  /** The nearest point on the course: the dashed line home, drawn only when lost. */
  wayBack: { at: LatLon; km: number } | null;
  cursorKm: number | null;
  /** True while a finger is on the map, so the page does not scroll under it. */
  onDragging: (dragging: boolean) => void;
};

/** A stretch of the route between two kept points, ready to draw. */
type Piece = { a: Projected; b: Projected; aBase: Projected; bBase: Projected; ahead: boolean; depth: number };

/**
 * The route in 3D, seen from behind and above the runner. The compass turns
 * it so the way the phone faces is up the screen. Hills stand up as walls
 * from the runner's own height: a wall ahead is a climb, a drop is a descent.
 * Still no tiles, for the same reason as the flat map.
 */
export function Map3D(props: Props) {
  const { race, reachedKm, you } = props;
  const { route } = race;
  const [distanceKm, setDistanceKm] = useState(0.45);
  const [pitchDeg, setPitchDeg] = useState(35);
  const compass = useHeading();
  const gestures = useGestures(distanceKm, pitchDeg, setDistanceKm, setPitchDeg, props.onDragging);

  const target: Plane = you.kind === 'measured' ? project(route.projection, you.at) : atKm(route, reachedKm).plane;
  const targetElevationM = atKm(route, props.hereKm).elevationM;
  // Without a compass (the simulator, or a broken one) the map turns to the way the route goes.
  const headingDeg = compass?.degrees ?? bearing(atKm(route, reachedKm).position, atKm(route, reachedKm + 0.05).position);
  const camera: Camera = { target, targetElevationM, headingDeg, pitchDeg, distanceKm, exaggeration, focal, anchor };
  const at = (p: Plane, elevationM: number) => toScreen(camera, p, elevationM);

  const pieces = piecesOf(visiblePoints(route.points, target, distanceKm), reachedKm, camera).sort((x, y) => y.depth - x.depth);
  const arrows = arrowRuns(route.points, target, distanceKm, reachedKm, reachedKm + props.aheadKm, camera).flatMap((run) =>
    arrowsAlong(run, width, height),
  );
  const youColour = props.lost ? colors.lost : props.uncertain ? colors.uncertain : colors.you;
  const cursor = props.cursorKm === null ? null : at(atKm(route, props.cursorKm).plane, atKm(route, props.cursorKm).elevationM);
  const home = props.lost && props.wayBack !== null ? at(project(route.projection, props.wayBack.at), atKm(route, props.wayBack.km).elevationM) : null;

  return (
    <View {...gestures.panHandlers} onLayout={(e) => gestures.setWidth(e.nativeEvent.layout.width)}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} style={{ backgroundColor: colors.mapGround }}>
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.mapGround} stopOpacity={1} />
            <Stop offset="1" stopColor={colors.mapGround} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d={gridOf(camera)} stroke={colors.line} strokeWidth={0.7} fill="none" />
        <Rect x={0} y={0} width={width} height={height * 0.55} fill="url(#sky)" />
        {pieces.map((p, i) => {
          const colour = p.ahead ? colors.route : colors.passed;
          const lineWidth = Math.min(4.5, Math.max(1, ((p.ahead ? 2.8 : 4) * distanceKm) / p.depth));
          return (
            <G key={i}>
              <Polygon points={polygonOf([p.a, p.b, p.bBase, p.aBase])} fill={colour} opacity={p.ahead ? 0.16 : 0.1} />
              <Line x1={p.a.x} y1={p.a.y} x2={p.b.x} y2={p.b.y} stroke={colour} strokeWidth={lineWidth} strokeLinecap="round" />
            </G>
          );
        })}
        {arrows.map((a, i) => (
          <Path
            key={i}
            d="M-3.5 -3.5 L1.5 0 L-3.5 3.5"
            fill="none"
            stroke={colors.paper}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            transform={`translate(${a.x} ${a.y}) rotate(${a.angle})`}
          />
        ))}
        {race.checkpoints.filter((c) => !(c.role === 'start' && loopsHome(race))).map((c) => {
          const point = atKm(route, c.km);
          const s = at(point.plane, point.elevationM);
          if (s === null || !inView(s)) return null;
          const r = Math.min(10, Math.max(4, (7 * distanceKm) / s.depthKm));
          const passed = c.km <= reachedKm && c.role !== 'start';
          return (
            <G key={c.id} opacity={passed ? 0.45 : 1}>
              <Circle cx={s.x} cy={s.y} r={r} fill={legendColour(race.checkpoints, c)} stroke={colors.ink} strokeWidth={1.5} />
              {r >= 6 && (
                <SvgText x={s.x} y={s.y + r * 0.42} fill={colors.ink} fontSize={r * 1.2} fontWeight="700" textAnchor="middle" fontFamily={mono}>
                  {markOf(race, c)}
                </SvgText>
              )}
            </G>
          );
        })}
        {home !== null && <Line x1={anchor.x} y1={anchor.y} x2={home.x} y2={home.y} stroke={colors.lost} strokeWidth={2} strokeDasharray="5 4" />}
        {you.kind !== 'none' && (
          <Path
            d="M0 -11 L8 8 L0 3 L-8 8 Z"
            fill={youColour}
            stroke={colors.ink}
            strokeWidth={1.5}
            strokeLinejoin="round"
            transform={`translate(${anchor.x} ${anchor.y})`}
          />
        )}
        {cursor !== null && inView(cursor) && (
          <G>
            <Circle cx={cursor.x} cy={cursor.y} r={5.5} fill={colors.scrub} stroke={colors.ink} strokeWidth={1.5} />
            <SvgText x={cursor.x} y={cursor.y - 12} fill={colors.scrub} fontSize={10} textAnchor="middle" fontFamily={mono}>
              km {kmValue(props.cursorKm ?? 0)}
            </SvgText>
          </G>
        )}
        <G transform={`translate(${width - 24} 24) rotate(${-headingDeg})`} opacity={0.85}>
          <Circle r={13} fill={colors.ink2} stroke={colors.line} strokeWidth={1} />
          <Path d="M0 -10 L4 0 L-4 0 Z" fill={colors.late} />
          <Path d="M0 10 L4 0 L-4 0 Z" fill={colors.muted} />
        </G>
      </Svg>
      <Text style={styles.source}>{compass === null ? 'Turned to the route' : compass.weak ? 'Compass weak' : 'Turned by compass'}</Text>
    </View>
  );
}

const inView = (s: { x: number; y: number }) => s.x >= -20 && s.x <= width + 20 && s.y >= -20 && s.y <= height + 20;

const polygonOf = (points: Projected[]): string => points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

/** How far around the runner is worth drawing: past this a piece is a few pixels. */
const radiusOf = (distanceKm: number): number => distanceKm * 6 + 0.3;

/**
 * The route points near the runner, thinned to about one every few metres on
 * screen. Each run is unbroken: a gap means the route left the circle.
 */
function visiblePoints(points: readonly Point[], target: Plane, distanceKm: number): Point[][] {
  const radius = radiusOf(distanceKm);
  const step = distanceKm / 25;
  const runs: Point[][] = [];
  let run: Point[] = [];
  points.forEach((p, i) => {
    if (planeDistanceKm(p.plane, target) > radius) {
      if (run.length > 1) runs.push(run);
      run = [];
      return;
    }
    const last = run[run.length - 1];
    if (last === undefined || planeDistanceKm(last.plane, p.plane) >= step || i === points.length - 1) run.push(p);
  });
  if (run.length > 1) runs.push(run);
  return runs;
}

function piecesOf(runs: Point[][], reachedKm: number, camera: Camera): Piece[] {
  const pieces: Piece[] = [];
  for (const run of runs) {
    for (let i = 1; i < run.length; i++) {
      const [from, to] = [run[i - 1], run[i]];
      const a = toScreen(camera, from.plane, from.elevationM);
      const b = toScreen(camera, to.plane, to.elevationM);
      const aBase = toScreen(camera, from.plane, camera.targetElevationM);
      const bBase = toScreen(camera, to.plane, camera.targetElevationM);
      if (a === null || b === null || aBase === null || bBase === null) continue;
      if (!inView(a) && !inView(b)) continue;
      pieces.push({ a, b, aBase, bBase, ahead: (from.km + to.km) / 2 >= reachedKm, depth: (a.depthKm + b.depthKm) / 2 });
    }
  }
  return pieces;
}

/** The stretch that carries arrows, on screen, cut wherever it leaves the view. */
function arrowRuns(points: readonly Point[], target: Plane, distanceKm: number, fromKm: number, toKm: number, camera: Camera) {
  const stretch = points.filter((p) => p.km >= fromKm && p.km <= toKm);
  return visiblePoints(stretch, target, distanceKm).flatMap((run) => {
    const out: { x: number; y: number }[][] = [[]];
    for (const p of run) {
      const s = toScreen(camera, p.plane, p.elevationM);
      if (s === null) out.push([]);
      else out[out.length - 1].push(s);
    }
    return out.filter((r) => r.length > 1);
  });
}

/** A ground grid at the runner's height, fixed to the earth, so turning and moving can be felt. */
function gridOf(camera: Camera): string {
  const radius = radiusOf(camera.distanceKm);
  const spacing = camera.distanceKm < 0.8 ? 0.1 : 0.5;
  const pieces = 8;
  const lines: string[] = [];
  const first = (centre: number) => Math.floor((centre - radius) / spacing) * spacing;
  const draw = (along: (t: number) => Plane) => {
    let pen = false;
    for (let k = 0; k <= pieces * 2; k++) {
      const s = toScreen(camera, along(-radius + (k * radius) / pieces), camera.targetElevationM);
      if (s === null) {
        pen = false;
        continue;
      }
      lines.push(`${pen ? 'L' : 'M'}${s.x.toFixed(1)} ${s.y.toFixed(1)}`);
      pen = true;
    }
  };
  for (let x = first(camera.target.x); x <= camera.target.x + radius; x += spacing) {
    draw((t) => ({ x, y: camera.target.y + t }));
  }
  for (let y = first(camera.target.y); y <= camera.target.y + radius; y += spacing) {
    draw((t) => ({ x: camera.target.x + t, y }));
  }
  return lines.join(' ');
}

/** Two fingers zoom; one finger up or down tilts. The compass does the turning. */
function useGestures(
  distanceKm: number,
  pitchDeg: number,
  setDistanceKm: (km: number) => void,
  setPitchDeg: (deg: number) => void,
  onDragging: (dragging: boolean) => void,
) {
  const screenWidth = useRef(width);
  const latest = useRef({ distanceKm, pitchDeg, onDragging });
  latest.current = { distanceKm, pitchDeg, onDragging };
  const start = useRef<{ distanceKm: number; pitchDeg: number; touches: { x: number; y: number }[] } | null>(null);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          latest.current.onDragging(true);
          start.current = { ...latest.current, touches: touchesOf(e.nativeEvent.touches) };
        },
        onPanResponderMove: (e) => {
          const touches = touchesOf(e.nativeEvent.touches);
          const begin = start.current;
          if (begin === null) return;
          if (touches.length !== begin.touches.length) {
            start.current = { ...latest.current, touches };
            return;
          }
          if (touches.length >= 2) {
            const zoom = spread(begin.touches) / Math.max(1, spread(touches));
            setDistanceKm(clamp(begin.distanceKm * zoom, distanceLimits));
          } else {
            const units = width / Math.max(1, screenWidth.current);
            setPitchDeg(clamp(begin.pitchDeg + (touches[0].y - begin.touches[0].y) * units * 0.25, pitchLimits));
          }
        },
        onPanResponderRelease: () => {
          start.current = null;
          latest.current.onDragging(false);
        },
        onPanResponderTerminate: () => {
          start.current = null;
          latest.current.onDragging(false);
        },
      }),
    [setDistanceKm, setPitchDeg],
  );
  return { panHandlers: responder.panHandlers, setWidth: (w: number) => (screenWidth.current = w) };
}

const clamp = (value: number, limits: { min: number; max: number }) => Math.min(limits.max, Math.max(limits.min, value));
const touchesOf = (touches: readonly { pageX: number; pageY: number }[]) => touches.map((t) => ({ x: t.pageX, y: t.pageY }));
const spread = (ts: { x: number; y: number }[]) => (ts.length < 2 ? 1 : Math.hypot(ts[0].x - ts[1].x, ts[0].y - ts[1].y));

const styles = StyleSheet.create({
  source: { position: 'absolute', left: 10, bottom: 8, fontFamily: mono, fontSize: 10.5, color: colors.muted },
});
