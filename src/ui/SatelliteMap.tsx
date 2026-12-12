import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import { LatLon } from '../core/geo';
import { Race } from '../core/race';
import { atKm, Point } from '../core/route';
import { You } from './CourseMap';
import { legendColour, loopsHome, markOf } from './legend';
import { colors, mono } from './theme';

type Props = {
  race: Race;
  reachedKm: number;
  you: You;
  lost: boolean;
  uncertain: boolean;
};

export type SatelliteHandle = { showMe: () => void; showAll: () => void };

/** Same shape as the 3D map card. */
const aspect = 320 / 400;

/** Route points closer than this are not needed on a phone screen. */
const stepKm = 0.015;

/**
 * Apple Maps satellite photos under the route (Iker, 2026-12-12). Apple Maps is
 * built into the iPhone, free, and allowed in apps; Google is not (Vietnam).
 * It needs internet: with no signal only the photos the phone already loaded
 * show, so load them at home first. The route, checkpoints and runner are
 * drawn by Paco and always show.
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

  const showAll = () => map.current?.fitToCoordinates(all, { edgePadding: { top: 30, right: 30, bottom: 30, left: 30 }, animated: true });
  useImperativeHandle(ref, () => ({
    showMe: () => map.current?.animateCamera({ center: coordinate({ position: here }), altitude: 900 }, { duration: 400 }),
    showAll,
  }));

  return (
    <MapView
      ref={map}
      style={styles.map}
      mapType="satellite"
      onMapReady={showAll}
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
  map: { width: '100%', aspectRatio: aspect },
  dot: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.ink },
  mark: { fontFamily: mono, fontSize: 10, fontWeight: '800', color: colors.ink },
  you: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: colors.paper },
});
