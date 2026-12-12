import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import MapView from 'react-native-maps';

import { loadRace, raceIds } from '../app/races';
import { MapIcon } from './MapIcon';
import { followAltitudeM, satelliteAspect } from './SatelliteMap';
import { colors, mono } from './theme';

type Stop = { latitude: number; longitude: number; altitude: number };

/** Around every race, so trails near the routes load too. */
const marginKm = 0.6;

/**
 * Two zooms: the running zoom (one screen is about 500 m by 600 m, so these
 * steps leave no gap) and a far one for the full-route view.
 */
const levels = [
  { altitude: followAltitudeM, stepXKm: 0.4, stepYKm: 0.5 },
  { altitude: 3000, stepXKm: 1.5, stepYKm: 1.8 },
];

/**
 * Time for Apple Maps to fetch the photos of one stop. It does not say when it
 * is done; at 0.9 s half the screen was often still grey.
 */
const waitMs = 1500;

/**
 * Loads the satellite photos of all of Núi Dinh while on Wi-Fi (Iker): the map
 * visits the whole area at the zooms Paco uses, so the iPhone keeps the photos
 * for the mountain, where there is no signal. Apple decides how long it keeps
 * them (usually days), so load on the day of the run or the day before.
 */
export function PhotoLoader({ onClose }: { onClose: () => void }) {
  const stops = useMemo(areaStops, []);
  const map = useRef<MapView>(null);
  const [done, setDone] = useState(0);
  const stop = useRef(false);

  const run = async () => {
    for (let i = 0; i < stops.length && !stop.current; i++) {
      setDone(i + 1);
      const { latitude, longitude, altitude } = stops[i];
      map.current?.setCamera({ center: { latitude, longitude }, heading: 0, pitch: 0, altitude });
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    if (!stop.current) onClose();
  };
  useEffect(() => () => void (stop.current = true), []);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.bar}>
        <Text style={styles.count}>
          {done} / {stops.length}
        </Text>
        <Pressable
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          onPress={() => {
            stop.current = true;
            onClose();
          }}
        >
          <MapIcon icon="close" colour={colors.paper} />
        </Pressable>
      </View>
      {/* The size of the running map: at one height, a bigger map would load a different zoom. */}
      <MapView ref={map} style={styles.map} mapType="satellite" onMapReady={run} scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false} />
    </SafeAreaView>
  );
}

/** A grid over every race's area, row by row, at each zoom. */
function areaStops(): Stop[] {
  const samples = raceIds().flatMap((id) => loadRace(id)?.race.route.points ?? []);
  const lats = samples.map((p) => p.position.lat);
  const lons = samples.map((p) => p.position.lon);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const kmPerLat = 110.57;
  const kmPerLon = 111.32 * Math.cos((midLat * Math.PI) / 180);
  const south = Math.min(...lats) - marginKm / kmPerLat;
  const north = Math.max(...lats) + marginKm / kmPerLat;
  const west = Math.min(...lons) - marginKm / kmPerLon;
  const east = Math.max(...lons) + marginKm / kmPerLon;
  const stops: Stop[] = [];
  for (const { altitude, stepXKm, stepYKm } of levels) {
    for (let lat = north; lat >= south - stepYKm / kmPerLat / 2; lat -= stepYKm / kmPerLat) {
      for (let lon = west; lon <= east + stepXKm / kmPerLon / 2; lon += stepXKm / kmPerLon) {
        stops.push({ latitude: lat, longitude: lon, altitude });
      }
    }
  }
  return stops;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ink },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  count: { fontFamily: mono, fontSize: 15, fontWeight: '700', color: colors.paper },
  close: { padding: 8, borderRadius: 9, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.ink3 },
  pressed: { transform: [{ translateY: 1 }] },
  map: { width: '100%', aspectRatio: satelliteAspect },
});
