import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Polygon, Rect, Stop, Text as SvgText } from 'react-native-svg';

import { Camera, Projected, toScreen } from '../core/camera';
import { bearing, haversineKm, LatLon, Plane, planeDistanceKm, project } from '../core/geo';
import { Race } from '../core/race';
import { atKm, Point } from '../core/route';
import { arrowsAlong, You } from './CourseMap';
import { legendColour, loopsHome, markOf } from './legend';
import { colors, kmOrMetres, kmValue, mono } from './theme';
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
  /** The nearest point on the course when off it: a red arrow and a dashed line show the way back. */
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
  /** How far a finger moved the map away from the runner. Zero = the map follows them. */
  const [offset, setOffset] = useState<Plane>({ x: 0, y: 0 });
  const compass = useHeading();

  const here: Plane = you.kind === 'measured' ? project(route.projection, you.at) : atKm(route, reachedKm).plane;
  const target: Plane = { x: here.x + offset.x, y: here.y + offset.y };
  const moved = offset.x !== 0 || offset.y !== 0;
  const targetElevationM = atKm(route, props.hereKm).elevationM;
  // Without a compass (the simulator, or a broken one) the map turns to the way the route goes.
  const headingDeg = compass?.degrees ?? bearing(atKm(route, reachedKm).position, atKm(route, reachedKm + 0.05).position);
  const gestures = useGestures({ distanceKm, pitchDeg, headingDeg, offset }, { setDistanceKm, setPitchDeg, setOffset }, props.onDragging);
  const camera: Camera = { target, targetElevationM, headingDeg, pitchDeg, distanceKm, exaggeration, focal, anchor };
  const at = (p: Plane, elevationM: number) => toScreen(camera, p, elevationM);

  const shown = (k: number) => k >= reachedKm - drawnBehindKm && k <= reachedKm + drawnAheadKm;
  const near = route.points.filter((p) => shown(p.km));
  const pieces = piecesOf(visiblePoints(near, target, distanceKm), reachedKm, camera).sort((x, y) => y.depth - x.depth);
  const arrows = arrowRuns(near, target, distanceKm, reachedKm, reachedKm + props.aheadKm, camera).flatMap((run) =>
    arrowsAlong(run, width, height),
  );
  const youColour = props.lost ? colors.lost : props.uncertain ? colors.uncertain : colors.you;
  const cursor = props.cursorKm === null ? null : at(atKm(route, props.cursorKm).plane, atKm(route, props.cursorKm).elevationM);
  const youAt = at(here, targetElevationM);
  const homePlane = props.wayBack === null ? null : project(route.projection, props.wayBack.at);
  const home = props.wayBack === null || homePlane === null ? null : at(homePlane, atKm(route, props.wayBack.km).elevationM);
  const way =
    props.wayBack !== null && homePlane !== null && you.kind === 'measured' && youAt !== null && inView(youAt)
      ? wayBackArrow(camera, here, homePlane, youAt, haversineKm(you.at, props.wayBack.at))
      : null;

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
        {race.checkpoints.filter((c) => shown(c.km) && !(c.role === 'start' && loopsHome(race))).map((c) => {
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
        {home !== null && youAt !== null && <Line x1={youAt.x} y1={youAt.y} x2={home.x} y2={home.y} stroke={colors.lost} strokeWidth={2} strokeDasharray="5 4" />}
        {way !== null && youAt !== null && (
          <G>
            <Path d="M24 -8 L40 0 L24 8 Z" fill={colors.lost} stroke={colors.ink} strokeWidth={1.2} transform={`translate(${youAt.x} ${youAt.y}) rotate(${way.angle})`} />
            <Rect x={way.label.x - way.text.length * 3.6 - 5} y={way.label.y - 9} width={way.text.length * 7.2 + 10} height={18} rx={5} fill={colors.lost} />
            <SvgText x={way.label.x} y={way.label.y + 4} fill={colors.ink} fontSize={12} fontWeight="700" textAnchor="middle" fontFamily={mono}>
              {way.text}
            </SvgText>
          </G>
        )}
        {you.kind !== 'none' && youAt !== null && inView(youAt) && (
          <Path
            d="M0 -11 L8 8 L0 3 L-8 8 Z"
            fill={youColour}
            stroke={colors.ink}
            strokeWidth={1.5}
            strokeLinejoin="round"
            transform={`translate(${youAt.x} ${youAt.y})`}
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
      {moved && (
        <Pressable style={({ pressed }) => [styles.back, pressed && styles.pressed]} onPress={() => setOffset({ x: 0, y: 0 })}>
          <Text style={styles.backText}>Back to me</Text>
        </Pressable>
      )}
      <Text style={styles.source}>{compass === null ? 'Turned to the route' : compass.weak ? 'Compass weak' : 'Turned by compass'}</Text>
    </View>
  );
}

/**
 * The way back to the route, as a turn on the screen around the runner. It
 * works even when the route is too far to be drawn: only the first few metres
 * of the direction are put through the camera.
 */
function wayBackArrow(camera: Camera, here: Plane, home: Plane, youAt: Projected, km: number) {
  const length = Math.max(1e-6, planeDistanceKm(here, home));
  const step = Math.min(0.02, length) / length;
  const ahead = toScreen(camera, { x: here.x + (home.x - here.x) * step, y: here.y + (home.y - here.y) * step }, camera.targetElevationM);
  const radians =
    ahead === null
      ? Math.PI / 2 // Straight behind the camera: point down the screen.
      : Math.atan2(ahead.y - youAt.y, ahead.x - youAt.x);
  const label = { x: youAt.x + Math.cos(radians) * 62, y: youAt.y + Math.sin(radians) * 50 };
  return { angle: (radians * 180) / Math.PI, label, text: kmOrMetres(km) };
}

const inView = (s: { x: number; y: number }) => s.x >= -20 && s.x <= width + 20 && s.y >= -20 && s.y <= height + 20;

const polygonOf = (points: Projected[]): string => points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

/**
 * Only this stretch of the route is drawn (Iker): the 3D map stays light, and
 * the other loops over the same trail do not show.
 */
const drawnBehindKm = 0.5;
const drawnAheadKm = 1;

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

type Look = { distanceKm: number; pitchDeg: number; headingDeg: number; offset: Plane };
type SetLook = { setDistanceKm: (km: number) => void; setPitchDeg: (deg: number) => void; setOffset: (offset: Plane) => void };

/**
 * Like Google Maps: one finger moves the map, two fingers pinch to zoom and
 * slide up or down together to tilt. The compass does the turning.
 */
function useGestures(look: Look, set: SetLook, onDragging: (dragging: boolean) => void) {
  const screenWidth = useRef(width);
  const latest = useRef({ look, set, onDragging });
  latest.current = { look, set, onDragging };
  const start = useRef<{ look: Look; touches: { x: number; y: number }[] } | null>(null);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          latest.current.onDragging(true);
          start.current = { look: latest.current.look, touches: touchesOf(e.nativeEvent.touches) };
        },
        onPanResponderMove: (e) => {
          const touches = touchesOf(e.nativeEvent.touches);
          const begin = start.current;
          if (begin === null) return;
          if (touches.length !== begin.touches.length) {
            start.current = { look: latest.current.look, touches };
            return;
          }
          const { set } = latest.current;
          const units = width / Math.max(1, screenWidth.current);
          const dx = (middle(touches).x - middle(begin.touches).x) * units;
          const dy = (middle(touches).y - middle(begin.touches).y) * units;
          if (touches.length >= 2) {
            const zoom = spread(begin.touches) / Math.max(1, spread(touches));
            set.setDistanceKm(clamp(begin.look.distanceKm * zoom, distanceLimits));
            set.setPitchDeg(clamp(begin.look.pitchDeg + dy * 0.25, pitchLimits));
            return;
          }
          // The ground under the finger follows the finger, measured where the runner stands.
          const { distanceKm, pitchDeg } = begin.look;
          const heading = (latest.current.look.headingDeg * Math.PI) / 180;
          const right = (-dx * distanceKm) / focal;
          const forward = (dy * distanceKm) / (focal * Math.sin((pitchDeg * Math.PI) / 180));
          set.setOffset({
            x: begin.look.offset.x + right * Math.cos(heading) + forward * Math.sin(heading),
            y: begin.look.offset.y + right * Math.sin(heading) - forward * Math.cos(heading),
          });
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
    [],
  );
  return { panHandlers: responder.panHandlers, setWidth: (w: number) => (screenWidth.current = w) };
}

const clamp = (value: number, limits: { min: number; max: number }) => Math.min(limits.max, Math.max(limits.min, value));
const touchesOf = (touches: readonly { pageX: number; pageY: number }[]) => touches.map((t) => ({ x: t.pageX, y: t.pageY }));
const middle = (ts: { x: number; y: number }[]) => ({
  x: ts.reduce((s, t) => s + t.x, 0) / ts.length,
  y: ts.reduce((s, t) => s + t.y, 0) / ts.length,
});
const spread = (ts: { x: number; y: number }[]) => (ts.length < 2 ? 1 : Math.hypot(ts[0].x - ts[1].x, ts[0].y - ts[1].y));

const styles = StyleSheet.create({
  back: {
    position: 'absolute',
    left: 10,
    top: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 9,
    backgroundColor: colors.tape,
  },
  backText: { fontFamily: mono, fontSize: 12, fontWeight: '700', color: colors.onTape },
  pressed: { transform: [{ translateY: 1 }] },
  source: { position: 'absolute', left: 10, bottom: 8, fontFamily: mono, fontSize: 10.5, color: colors.muted },
});
