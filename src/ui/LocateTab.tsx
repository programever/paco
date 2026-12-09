import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Climb } from '../core/climbs';
import { project } from '../core/geo';
import { acceptableAccuracyM } from '../core/position';
import { Race } from '../core/race';
import { atKm } from '../core/route';
import { Run } from '../core/run';
import { CourseMap, fitAll, fitTo, MapView, You } from './CourseMap';
import { Map3D } from './Map3D';
import { Profile } from './Profile';
import { colors, kmValue, mono } from './theme';

type Props = {
  race: Race;
  climbs: readonly Climb[];
  run: Run | null;
  view: MapView;
  onView: (view: MapView) => void;
  aheadText: string;
  onAheadText: (text: string) => void;
  cursorKm: number | null;
  onCursor: (km: number | null) => void;
  onDragging: (dragging: boolean) => void;
};

const defaultAheadM = 500;

/** Blank or nonsense falls back to the default, so clearing the box to retype does not blank the arrows. */
export function aheadKmOf(text: string): number {
  const metres = Number.parseInt(text.trim(), 10);
  return (Number.isFinite(metres) && metres >= 0 ? metres : defaultAheadM) / 1000;
}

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
  // 3D first: it is the map to run with. The flat map is for looking around.
  const [flat, setFlat] = useState(false);
  const me = () => {
    props.onCursor(null);
    setFlat(true);
    props.onView(fitTo(you.kind === 'measured' ? project(race.route.projection, you.at) : atKm(race.route, reached).plane));
  };

  return (
    <View>
      {run !== null && <Guide run={run} />}
      <View style={styles.mapCard}>
        {flat ? (
          <CourseMap
            race={race}
            view={props.view}
            onView={props.onView}
            reachedKm={reached}
            aheadKm={aheadKmOf(props.aheadText)}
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
            aheadKm={aheadKmOf(props.aheadText)}
            you={you}
            lost={away}
            uncertain={run?.routeState === 'uncertain'}
            wayBack={away && run?.nearest != null ? { at: run.nearest.snap, km: run.nearest.km } : null}
            cursorKm={props.cursorKm}
            onDragging={props.onDragging}
          />
        )}
        <View style={styles.mapFoot}>
          <View style={styles.ahead}>
            <Text style={styles.label}>Arrows m</Text>
            <TextInput
              style={styles.input}
              value={props.aheadText}
              onChangeText={props.onAheadText}
              keyboardType="number-pad"
              returnKeyType="done"
            />
          </View>
          <View style={styles.narrow}>
            <MiniButton label="3D" on={!flat} onPress={() => setFlat(false)} />
          </View>
          <View style={styles.grow}>
            <MiniButton label="My position" onPress={me} />
          </View>
          <View style={styles.grow}>
            <MiniButton
              label="Full route"
              onPress={() => {
                setFlat(true);
                props.onView(fitAll(race.route));
              }}
            />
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

function MiniButton({ label, on = false, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable style={({ pressed }) => [styles.mini, on && styles.miniOn, pressed && styles.pressed]} onPress={onPress}>
      <Text style={[styles.miniText, on && styles.miniTextOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  guide: { marginTop: 14, borderRadius: 14, paddingVertical: 15, paddingHorizontal: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.ink2 },
  head: { fontFamily: mono, fontSize: 13.5, fontWeight: '800', letterSpacing: 0.5, color: colors.paper },
  reject: { fontSize: 13.5, fontWeight: '600', color: colors.late },
  mapCard: { marginTop: 14, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.line, borderRadius: 14, overflow: 'hidden' },
  mapFoot: { flexDirection: 'row', gap: 8, padding: 10, paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: colors.line, alignItems: 'flex-end' },
  ahead: { width: 64 },
  grow: { flex: 1 },
  narrow: { width: 52 },
  label: { fontSize: 10.5, color: colors.muted, marginBottom: 3 },
  input: {
    backgroundColor: colors.ink,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 9,
    color: colors.paper,
    fontFamily: mono,
    fontSize: 14,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  mini: { alignItems: 'center', minHeight: 38, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 9, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.ink3, justifyContent: 'center' },
  miniText: { fontFamily: mono, fontSize: 12, fontWeight: '700', color: colors.paper },
  miniOn: { backgroundColor: colors.tape, borderColor: colors.tape },
  miniTextOn: { color: colors.onTape },
  pressed: { transform: [{ translateY: 1 }] },
});
