import Svg, { Circle, Path } from 'react-native-svg';

export type Icon = 'mountain' | 'satellite' | 'pin' | 'map' | 'download' | 'close';

/** The map buttons' pictures (Iker: no words). Drawn, not emoji: emoji showed as "?" boxes. */
export function MapIcon({ icon, colour }: { icon: Icon; colour: string }) {
  const line = { stroke: colour, strokeWidth: 1.8, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const, fill: 'none' };
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      {icon === 'mountain' && <Path d="M2 20 L9 7 L13 13 L16 9 L22 20 Z" {...line} />}
      {icon === 'satellite' && (
        <>
          <Path d="M9 9 L15 15 M10 4 L4 10 L7 13 L13 7 Z M20 14 L14 20 L11 17 L17 11 Z" {...line} />
          <Path d="M17 4 a3 3 0 0 1 3 3 M17 1 a6 6 0 0 1 6 6" {...line} />
        </>
      )}
      {icon === 'pin' && (
        <>
          <Path d="M12 22 C12 22 5 14 5 9 a7 7 0 0 1 14 0 C19 14 12 22 12 22 Z" {...line} />
          <Circle cx={12} cy={9} r={2.5} fill={colour} />
        </>
      )}
      {icon === 'download' && <Path d="M12 3 L12 15 M7 10 L12 15 L17 10 M4 17 L4 21 L20 21 L20 17" {...line} />}
      {icon === 'close' && <Path d="M6 6 L18 18 M18 6 L6 18" {...line} />}
      {icon === 'map' && <Path d="M3 6 L9 3 L15 6 L21 3 L21 18 L15 21 L9 18 L3 21 Z M9 3 L9 18 M15 6 L15 21" {...line} />}
    </Svg>
  );
}
