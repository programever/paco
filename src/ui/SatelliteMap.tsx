import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import { bearing, haversineKm, LatLon } from '../core/geo';
import { Race } from '../core/race';
import { atKm, Point } from '../core/route';
import { You } from './CourseMap';
import { legendColour, loopsHome, markOf } from './legend';
import { colors, mono } from './theme';
import { useHeading } from './WayArrow';

type Props = {
  race: Race;
  reachedKm: number;
  you: You;
  lost: boolean;
  uncertain: boolean;
};

export type SatelliteHandle = { showMe: () => void; showAll: () => void; loadPhotos: () => void };

/** Same shape as the 3D map card. */
const aspect = 320 / 400;

/** How high the camera sits when it follows the runner: about 500 m of ground across the screen. */
const followAltitudeM = 800;

/** Stops of the photo loading: one screen at the running zoom covers about 500 m, so this leaves no gap. */
const loadStepKm = 0.25;

/** Time for Apple Maps to fetch the photos of one stop. */
const loadWaitMs = 900;

/** Route points closer than this are not needed on a phone screen. */
const stepKm = 0.015;

/**
 * Apple Maps satellite photos under the route (Iker, 2026-12-12). Apple Maps is
 * built into the iPhone, free, and allowed in apps; Google is not (Vietnam).
 * It needs internet: with no signal only the photos the phone already loaded
 * show, so load them at home first. The route, checkpoints and runner are
 * drawn by Paco and always show.
 *
 * It opens like the 3D map (Iker): on the runner, turned by the phone compass.
 * A finger moves it freely; the pin follows the runner again.
 *
 * Loading photos (Iker): on Wi-Fi before a run, the map visits the whole route
 * at the running zoom, so the iPhone keeps those photos for the mountain, where
 * there is no signal. Apple decides how long it keeps them (usually days).
 */
export const SatelliteMap = forwardRef<SatelliteHandle, Props>(function SatelliteMap(props, ref) {
  const { race, reachedKm, you } = props;
  const map = useRef<MapView>(null);
  const line = useMemo(() => thin(race.route.points), [race]);
  const passed = line.filter((p) => p.km <= reachedKm).map(coordinate);
  const ahead = line.filter((p) => p.km >= reachedKm).map(coordinate);
  const here: LatLon = you.kind === 'measured' ? you.at : atKm(race.route, reachedKm).position;
  const youColour = props.lost ? colors.lost : props.uncertain ? colors.uncertain : colors.you;
  const all = useMemo(() => line.map(coordinate), [line]);
  const [follow, setFollow] = useState(true);
  const compass = useHeading(follow);
  // Without a compass (the simulator, or a broken one) the map turns to the way the route goes.
  const headingDeg = compass?.degrees ?? bearing(atKm(race.route, reachedKm).position, atKm(race.route, reachedKm + 0.05).position);

  const aim = () =>
    map.current?.animateCamera({ center: coordinate({ position: here }), heading: headingDeg, pitch: 0, altitude: followAltitudeM }, { duration: 300 });
  useEffect(() => {
    if (follow) aim();
  }, [follow, headingDeg, here.lat, here.lon]);

  const [loading, setLoading] = useState<{ done: number; total: number } | null>(null);
  const stop = useRef(false);
  useEffect(() => () => void (stop.current = true), []);
  const loadPhotos = async () => {
    stop.current = false;
    setFollow(false);
    const stops = stopsAlong(line);
    for (let i = 0; i < stops.length && !stop.current; i++) {
      setLoading({ done: i, total: stops.length });
      map.current?.setCamera({ center: coordinate(stops[i]), heading: 0, pitch: 0, altitude: followAltitudeM });
      await new Promise((resolve) => setTimeout(resolve, loadWaitMs));
    }
    setLoading(null);
    if (!stop.current) setFollow(true);
  };

  const showAll = () => {
    stop.current = true;
    setFollow(false);
    map.current?.setCamera({ heading: 0 });
    map.current?.fitToCoordinates(all, { edgePadding: { top: 30, right: 30, bottom: 30, left: 30 }, animated: true });
  };
  const showMe = () => {
    stop.current = true;
    if (follow) aim();
    else setFollow(true);
  };
  useImperativeHandle(ref, () => ({ showMe, showAll, loadPhotos }));

  return (
    <View>
      <MapView
        ref={map}
        style={styles.map}
        mapType="satellite"
        onMapReady={() => follow && aim()}
        onPanDrag={() => {
          stop.current = true;
          setFollow(false);
        }}
        showsPointsOfInterests={false}
        showsCompass
        pitchEnabled={false}
        toolbarEnabled={false}
      >
        <Polyline coordinates={passed} strokeColor={colors.passed} strokeWidth={4} />
        <Polyline coordinates={ahead} strokeColor={colors.route} strokeWidth={4} />
        {race.checkpoints
          .filter((c) => !(c.role === 'start' && loopsHome(race)))
          .map((c) => (
            <Marker key={c.id} coordinate={coordinate(atKm(race.route, c.km))} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
              <View style={[styles.dot, { backgroundColor: legendColour(race.checkpoints, c), opacity: c.km <= reachedKm && c.role !== 'start' ? 0.5 : 1 }]}>
                <Text style={styles.mark}>{markOf(race, c)}</Text>
              </View>
            </Marker>
          ))}
        {you.kind !== 'none' && (
          <Marker coordinate={coordinate({ position: here })} anchor={{ x: 0.5, y: 0.5 }}>
            <View style={[styles.you, { backgroundColor: youColour }]} />
          </Marker>
        )}
      </MapView>
      {loading !== null && (
        <View style={styles.loading} pointerEvents="none">
          <Text style={styles.loadingText}>
            {loading.done + 1} / {loading.total}
          </Text>
        </View>
      )}
    </View>
  );
});

/** Places along the route one load step apart; trails run twice are visited once. */
function stopsAlong(points: readonly Point[]): Point[] {
  const stops: Point[] = [];
  for (const p of points) {
    if (stops.every((s) => haversineKm(s.position, p.position) >= loadStepKm)) stops.push(p);
  }
  return stops;
}

const coordinate = (p: { position: LatLon }) => ({ latitude: p.position.lat, longitude: p.position.lon });

function thin(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last === undefined || p.km - last.km >= stepKm || p === points[points.length - 1]) out.push(p);
  }
  return out;
}

const styles = StyleSheet.create({
  map: { width: '100%', aspectRatio: aspect },
  dot: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.ink },
  mark: { fontFamily: mono, fontSize: 10, fontWeight: '800', color: colors.ink },
  loading: { position: 'absolute', top: 10, left: 10, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: colors.ink },
  loadingText: { fontFamily: mono, fontSize: 13, fontWeight: '700', color: colors.paper },
  you: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: colors.paper },
});
