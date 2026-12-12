import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import { bearing, LatLon } from '../core/geo';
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

export type SatelliteHandle = { showMe: () => void; showAll: () => void };

/** Same shape as the 3D map card. */
export const satelliteAspect = 320 / 400;

/** How high the camera sits when it follows the runner: about 500 m of ground across the screen. */
export const followAltitudeM = 800;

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
 * With no signal, load the photos of Núi Dinh first: the button on the races list.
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

  const showAll = () => {
    setFollow(false);
    map.current?.setCamera({ heading: 0 });
    map.current?.fitToCoordinates(all, { edgePadding: { top: 30, right: 30, bottom: 30, left: 30 }, animated: true });
  };
  useImperativeHandle(ref, () => ({ showMe: () => (follow ? aim() : setFollow(true)), showAll }));

  return (
    <MapView
      ref={map}
      style={styles.map}
      mapType="satellite"
      onMapReady={() => follow && aim()}
      onPanDrag={() => setFollow(false)}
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
  );
});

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
  map: { width: '100%', aspectRatio: satelliteAspect },
  dot: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.ink },
  mark: { fontFamily: mono, fontSize: 10, fontWeight: '800', color: colors.ink },
  you: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: colors.paper },
});
