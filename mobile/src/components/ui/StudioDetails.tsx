import { Image, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, {
  Defs,
  Ellipse,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { finishes, headingStyle, studioIds, type Finish, type StudioId } from "../../lib/studio";
import { AppText } from "./AppText";

export function StudioArt({
  finish: f,
  height,
  compact = false,
}: {
  finish: Finish;
  height: number;
  compact?: boolean;
}) {
  if (compact && f.id === "shinobi")
    return (
      <View
        pointerEvents="none"
        style={{ position: "absolute", left: 56, bottom: 4, width: 41, height: 5 }}
      >
        <Svg width="41" height="5" viewBox="0 0 41 5">
          <Path d="M0 2L29 0 25 2 41 2 8 4 1 5Z" fill={f.detail} />
        </Svg>
      </View>
    );
  const size = compact ? 54 : height;
  const toolbar = !compact && height > 64 && height < 170;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[StyleSheet.absoluteFill, { height: size, overflow: "hidden" }]}
    >
      {f.id === "shinobi" && !compact ? (
        <Image
          source={require("./shinobi.webp")}
          resizeMode="cover"
          style={{
            position: "absolute",
            right: toolbar ? 78 : -size * 0.08,
            top: -size * 0.54,
            height: size * 1.68,
            width: size * 2.99,
            opacity: 0.88,
          }}
        />
      ) : null}
      <Svg width="100%" height="100%" viewBox="0 0 360 120" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="fadeSide">
            <Stop stopColor={f.deep} offset="0" />
            <Stop stopColor={f.deep} offset={toolbar ? "0.29" : "0.46"} />
            <Stop stopColor={f.deep} offset={toolbar ? "0.60" : "0.83"} stopOpacity="0.08" />
            <Stop
              stopColor={f.deep}
              offset={toolbar ? "0.77" : "0.94"}
              stopOpacity={toolbar ? 1 : 0.31}
            />
            <Stop stopColor={f.deep} offset="1" stopOpacity={toolbar ? 1 : 0.58} />
          </LinearGradient>
          <LinearGradient id="fadeDown" x1="0%" x2="0%" y1="0%" y2="100%">
            <Stop offset="0" stopColor={f.deep} stopOpacity="0" />
            <Stop offset="0.6" stopColor={f.deep} stopOpacity="0.04" />
            <Stop offset="1" stopColor={f.deep} />
          </LinearGradient>
          <RadialGradient id="halo" cx="95%" cy="0%" rx="62%" ry="105%">
            <Stop offset="0" stopColor={f.detail} stopOpacity="0.12" />
            <Stop offset="1" stopColor={f.detail} stopOpacity="0" />
          </RadialGradient>
          <LinearGradient id="arc">
            <Stop offset="0" stopColor={f.detail} stopOpacity="0" />
            <Stop offset="0.55" stopColor={f.detail} stopOpacity="0.85" />
            <Stop offset="1" stopColor={f.detail} stopOpacity="0.22" />
          </LinearGradient>
        </Defs>
        {f.id === "one-dark" ? (
          <>
            <Path d="M201 62h26v29" stroke={f.fill} strokeWidth="2" opacity=".14" fill="none" />
            <Path d="M205 69h26v29" stroke={f.detail} strokeWidth="2" opacity=".14" fill="none" />
          </>
        ) : f.id === "shinobi" ? (
          <>
            {!compact && <Rect width="360" height="120" fill="url(#fadeSide)" />}
            {!compact && <Rect width="360" height="120" fill="url(#fadeDown)" />}
            <Path
              d={compact ? "M17 107l36-6-4 3 19 1-51 8z" : "M18 94l45-4-8 2 17 1-54 4z"}
              fill={f.detail}
              opacity=".92"
            />
          </>
        ) : (
          <>
            <Rect width="360" height="120" fill="url(#halo)" />
            <Ellipse
              cx="356"
              cy="-16"
              rx="162"
              ry="78"
              fill="none"
              stroke={f.fill}
              strokeWidth="13"
              opacity=".035"
            />
            <Ellipse
              cx="356"
              cy="-16"
              rx="162"
              ry="78"
              fill="none"
              stroke={f.fill}
              strokeWidth="5"
              opacity=".08"
            />
            <Ellipse
              cx="356"
              cy="-16"
              rx="162"
              ry="78"
              fill="none"
              stroke="url(#arc)"
              strokeWidth="1.25"
            />
          </>
        )}
      </Svg>
    </View>
  );
}

export function SelectionMark({ finish: f }: { finish: Finish }) {
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={{ position: "absolute", start: 4, top: "50%", marginTop: -10, width: 5, height: 20 }}
    >
      {f.id === "shinobi" ? (
        <Svg viewBox="0 0 5 20" width="5" height="20">
          <Path fill={f.detail} d="M1 1L4 0 3 5 5 4 3 18 2 16 0 20z" />
        </Svg>
      ) : (
        <View
          style={{
            width: 3,
            height: 20,
            borderRadius: f.id === "remi" ? 3 : 0,
            backgroundColor: f.fill,
          }}
        >
          {f.id === "remi" && (
            <View
              style={{
                position: "absolute",
                inset: -4,
                borderRadius: 6,
                backgroundColor: "#FF405720",
              }}
            />
          )}
        </View>
      )}
    </View>
  );
}

export function StudioChoices({
  selected,
  disabled,
  onSelect,
}: {
  selected: string | null;
  disabled: boolean;
  onSelect: (id: StudioId) => void;
}) {
  const { fontScale, width } = useWindowDimensions();
  const stacked = width < 345 || fontScale > 1.2;
  return (
    <View
      accessibilityRole="radiogroup"
      style={{ flexDirection: stacked ? "column" : "row", gap: 8 }}
    >
      {studioIds.map((id) => {
        const f = finishes[id],
          chosen = selected === id;
        return (
          <Pressable
            key={id}
            accessibilityLabel={f.name}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen, disabled }}
            disabled={disabled}
            onPress={() => onSelect(id)}
            style={({ pressed }) => ({
              flex: stacked ? undefined : 1,
              minHeight: stacked ? 62 : 94,
              overflow: "hidden",
              justifyContent: "flex-end",
              borderRadius: f.panel,
              borderWidth: 1.5,
              borderColor: chosen ? f.accent : f.edge,
              backgroundColor: pressed ? f.selected : f.deep,
              paddingHorizontal: 10,
              paddingBottom: 11,
              opacity: disabled ? 0.6 : 1,
            })}
          >
            <StudioArt finish={f} height={stacked ? 58 : 60} />
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                marginTop: stacked ? 12 : 52,
              }}
            >
              {chosen && (
                <View
                  style={{
                    width: 6,
                    height: 6,
                    backgroundColor: f.fill,
                    borderRadius: f.id === "shinobi" ? 0 : 4,
                  }}
                />
              )}
              <AppText style={{ ...headingStyle(f), fontSize: 14, lineHeight: 20, flexShrink: 1 }}>
                {f.name}
              </AppText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
