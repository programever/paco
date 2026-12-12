import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Climb } from '../core/climbs';
import { project } from '../core/geo';
import { acceptableAccuracyM } from '../core/position';
import { Race } from '../core/race';
import { atKm } from '../core/route';
import { Run } from '../core/run';
import { CourseMap, fitAll, fitTo, MapView, You } from './CourseMap';
import { Map3D } from './Map3D';
import { Icon, MapIcon } from './MapIcon';
import { Profile } from './Profile';
import { SatelliteHandle, SatelliteMap } from './SatelliteMap';
import { colors, kmValue, mono } from './theme';

type Props = {
  race: Race;
  climbs: readonly Climb[];
  run: Run | null;
  view: MapView;
  onView: (view: MapView) => void;
  cursorKm: number | null;
  onCursor: (km: number | null) => void;
  onDragging: (dragging: boolean) => void;
};

/** How far past the runner the route carries direction arrows (Iker: always 300 m). */
const aheadKm = 0.3;

export function LocateTab(props: Props) {
  const { race, run } = props;
  const reached = run?.km ?? 0;
  const lost = run?.routeState === 'off-route' && run.memory.joined;
  // Off the route, or not on it yet: the 3D map points the way back.
  const away = run != null && run.nearest !== null && (lost || (!run.memory.joined && run.routeState !== 'on-route'));
  const you: You =
    run?.declared === true
      ? { kind: 'declared' }
      : run?.latestFix == null
        ? { kind: 'none' }
        : { kind: 'measured', at: run.latestFix.at, accuracyM: run.latestFix.accuracyM };
  // 3D first: it is the map to run with. The flat and satellite maps are for looking around.
  const [mode, setMode] = useState<'3d' | 'flat' | 'satellite'>('3d');
  const flat = mode === 'flat';
  const satellite = useRef<SatelliteHandle>(null);
  const me = () => {
    props.onCursor(null);
    if (mode === 'satellite') return satellite.current?.showMe();
    setMode('flat');
    props.onView(fitTo(you.kind === 'measured' ? project(race.route.projection, you.at) : atKm(race.route, reached).plane));
  };
  const all = () => {
    if (mode === 'satellite') return satellite.current?.showAll();
    setMode('flat');
    props.onView(fitAll(race.route));
  };

  return (
    <View>
      {run !== null && <Guide run={run} />}
      <View style={styles.mapCard}>
        {mode === 'satellite' ? (
          <SatelliteMap ref={satellite} race={race} reachedKm={reached} you={you} lost={lost} uncertain={run?.routeState === 'uncertain'} />
        ) : flat ? (
          <CourseMap
            race={race}
            view={props.view}
            onView={props.onView}
            reachedKm={reached}
            aheadKm={aheadKm}
            you={you}
            lost={lost}
            uncertain={run?.routeState === 'uncertain'}
            wayBack={lost ? (run?.nearest?.snap ?? null) : null}
            cursorKm={props.cursorKm}
            breadcrumbs={run?.breadcrumbs ?? []}
            onDragging={props.onDragging}
          />
        ) : (
          <Map3D
            race={race}
            reachedKm={reached}
            hereKm={run?.nearest?.km ?? reached}
            aheadKm={aheadKm}
            you={you}
            lost={away}
            uncertain={run?.routeState === 'uncertain'}
            wayBack={away && run?.nearest != null ? { at: run.nearest.snap, km: run.nearest.km } : null}
            cursorKm={props.cursorKm}
            onDragging={props.onDragging}
          />
        )}
        <View style={styles.mapFoot}>
          {/* Pictures only, no words (Iker). */}
          <View style={styles.grow}>
            <MiniButton icon="mountain" on={mode === '3d'} onPress={() => setMode('3d')} />
          </View>
          <View style={styles.grow}>
            <MiniButton icon="satellite" on={mode === 'satellite'} onPress={() => setMode('satellite')} />
          </View>
          <View style={styles.grow}>
            <MiniButton icon="pin" onPress={me} />
          </View>
          {mode === 'satellite' && (
            <View style={styles.grow}>
              <MiniButton icon="download" onPress={() => satellite.current?.loadPhotos()} />
            </View>
          )}
          <View style={styles.grow}>
            <MiniButton icon="map" on={flat} onPress={all} />
          </View>
        </View>
      </View>
      <Profile race={race} climbs={props.climbs} reachedKm={reached} cursorKm={props.cursorKm} onCursor={props.onCursor} onDragging={props.onDragging} />
    </View>
  );
}

/**
 * Only what the 3D map cannot show: no position yet, or a GPS too weak to
 * move the km. On the route, off it or not sure, the map itself says so.
 */
function Guide({ run }: { run: Run }) {
  const fix = run.latestFix;
  if (fix === null || run.nearest === null || run.routeState === null) {
    return (
      <View style={styles.guide}>
        <Text style={styles.head}>{run.declared ? `KM ${kmValue(run.km)} · ENTERED` : 'WAITING FOR GPS'}</Text>
      </View>
    );
  }
  if (fix.accuracyM <= acceptableAccuracyM) return null;
  return (
    <View style={styles.guide}>
      <Text style={styles.reject}>GPS ±{Math.round(fix.accuracyM)} m · km not updated</Text>
    </View>
  );
}

function MiniButton({ icon, on = false, onPress }: { icon: Icon; on?: boolean; onPress: () => void }) {
  return (
    <Pressable style={({ pressed }) => [styles.mini, on && styles.miniOn, pressed && styles.pressed]} onPress={onPress}>
      <MapIcon icon={icon} colour={on ? colors.onTape : colors.paper} />
    </Pressable>
  );
}


const styles = StyleSheet.create({
  guide: { marginTop: 14, borderRadius: 14, paddingVertical: 15, paddingHorizontal: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.ink2 },
  head: { fontFamily: mono, fontSize: 13.5, fontWeight: '800', letterSpacing: 0.5, color: colors.paper },
  reject: { fontSize: 13.5, fontWeight: '600', color: colors.late },
  mapCard: { marginTop: 14, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.line, borderRadius: 14, overflow: 'hidden' },
  mapFoot: { flexDirection: 'row', gap: 8, padding: 10, paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: colors.line, alignItems: 'flex-end' },
  grow: { flex: 1 },
  mini: { alignItems: 'center', minHeight: 38, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 9, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.ink3, justifyContent: 'center' },
  miniOn: { backgroundColor: colors.tape, borderColor: colors.tape },
  pressed: { transform: [{ translateY: 1 }] },
});
