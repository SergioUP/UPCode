import { useFinish } from "../../lib/studio";
import { StudioArt } from "./StudioDetails";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { useControlTheme } from "./useControlTheme";

// Fixed-size decoration stays outside scrolling lists and never intercepts touches.
export function SyncTint({
  height = 172,
  compact = false,
}: {
  height?: number;
  compact?: boolean;
}) {
  const finish = useFinish();
  const dark = useControlTheme().colorScheme === "dark";
  if (finish) return <StudioArt finish={finish} height={height} compact={compact} />;
  return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { height }]}>
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 400 180">
        <Defs>
          <RadialGradient id="aqua" cx="4%" cy="0%" rx="86%" ry="93%">
            <Stop
              offset="0"
              stopColor={dark ? "#14b8c5" : "#22d3c4"}
              stopOpacity={dark ? 0.29 : 0.21}
            />
            <Stop offset="1" stopColor="#0ea5e9" stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="indigo" cx="92%" cy="0%" rx="84%" ry="98%">
            <Stop
              offset="0"
              stopColor={dark ? "#8b5cf6" : "#818cf8"}
              stopOpacity={dark ? 0.34 : 0.25}
            />
            <Stop offset="1" stopColor="#6062f8" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="400" height="180" fill="url(#aqua)" />
        <Rect width="400" height="180" fill="url(#indigo)" />
      </Svg>
    </View>
  );
}

export function SyncAccent() {
  const finish = useFinish();
  if (finish)
    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: finish.fill }]}
      />
    );
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="68%">
            <Stop offset="0" stopColor="#087283" />
            <Stop offset="0.5" stopColor="#2854c8" />
            <Stop offset="1" stopColor="#6540c8" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#accent)" />
      </Svg>
    </View>
  );
}
