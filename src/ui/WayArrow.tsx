import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { colors, mono } from './theme';

type Heading = { readonly degrees: number; readonly weak: boolean };

/** Smaller turns than this are not worth drawing the screen again. */
const minTurnDeg = 2;

/**
 * Where the top of the phone points, in degrees from true north. Only runs
 * while something that needs it is on screen: the compass costs battery.
 */
export function useHeading(enabled = true): Heading | null {
  const [heading, setHeading] = useState<Heading | null>(null);
  const last = useRef<Heading | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let subscription: Location.LocationSubscription | null = null;
    let stopped = false;
    Location.watchHeadingAsync((h) => {
      const degrees = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
      // iOS level 0 means more than 50 degrees of doubt.
      const next = { degrees, weak: h.accuracy === 0 };
      const before = last.current;
      if (before !== null && before.weak === next.weak && Math.abs(turnDeg(before.degrees, degrees)) < minTurnDeg) return;
      last.current = next;
      setHeading(next);
    })
      .then((s) => (stopped ? s.remove() : (subscription = s)))
      .catch(() => setHeading(null));
    return () => {
      stopped = true;
      subscription?.remove();
    };
  }, [enabled]);
  return enabled ? heading : null;
}

/** The short way round from one heading to another, -180 to 180. */
const turnDeg = (from: number, to: number): number => ((to - from + 540) % 360) - 180;

/**
 * A big arrow that points at the target whichever way the phone faces. Without
 * a compass it falls back to a fixed arrow with north at the top of the screen.
 */
export function WayArrow({ bearing, fallback }: { bearing: number; fallback: string }) {
  const heading = useHeading();
  if (heading === null) return <Text style={styles.fixed}>{fallback}</Text>;
  const turn = (bearing - heading.degrees + 360) % 360;
  return (
    <View style={styles.box}>
      <View style={{ transform: [{ rotate: `${turn}deg` }] }}>
        <Svg width={120} height={120} viewBox="-60 -60 120 120">
          <Path d="M0 -54 L34 18 L10 8 L10 50 L-10 50 L-10 8 L-34 18 Z" fill={colors.paper} />
        </Svg>
      </View>
      {heading.weak && <Text style={styles.weak}>Compass weak</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', marginTop: 12, marginBottom: 8 },
  fixed: { fontSize: 44, lineHeight: 50, marginTop: 10, marginBottom: 6, color: colors.paper },
  weak: { marginTop: 6, fontFamily: mono, fontSize: 12, fontWeight: '700', color: colors.warn },
});
