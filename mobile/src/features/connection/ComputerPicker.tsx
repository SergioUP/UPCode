import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { type EnvironmentId } from "@t3tools/contracts";
import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { useFinish } from "../../lib/studio";
import type { HomeListFilterMenuEnvironment } from "../home/home-list-filter-menu";

type Computer = HomeListFilterMenuEnvironment & { readonly connectionState: string };

export function ComputerPicker({
  computers,
  selected,
  onSelect,
}: {
  computers: readonly Computer[];
  selected: EnvironmentId | null;
  onSelect: (id: EnvironmentId | null) => void;
}) {
  const finish = useFinish();
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / fontScale < 350;
  const name = (pc: Computer) =>
    computers.some((c) => c !== pc && c.label === pc.label)
      ? pc.label + " · " + pc.environmentId.slice(-6)
      : pc.label;
  const active = computers.find((pc) => pc.environmentId === selected);
  if (active)
    return (
      <Pressable
        onPress={() => onSelect(null)}
        accessibilityRole="button"
        className="min-h-14 flex-row items-center gap-3 bg-header px-5 py-2"
      >
        <SymbolView name={active.icon} size={19} tintColorClassName="accent-primary-text" />
        <View className={narrow ? "flex-1 gap-1" : "flex-1 flex-row gap-2 items-center"}>
          <AppText
            numberOfLines={2}
            ellipsizeMode="middle"
            className={
              narrow
                ? "text-base font-t3-semibold text-header-foreground"
                : "flex-1 text-base font-t3-semibold text-header-foreground"
            }
          >
            {name(active)}
          </AppText>
          <AppText className="text-sm text-primary-text">Cambiar equipo</AppText>
        </View>
        <SymbolView name="chevron.down" size={14} tintColorClassName="accent-primary-text" />
      </Pressable>
    );
  return (
    <ScrollView
      className="flex-1 bg-screen"
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: 120 }}
    >
      <AppText textRole="largeTitle" className="mb-5 font-t3-bold">
        Mis equipos
      </AppText>
      <View
        className="overflow-hidden bg-grouped-card"
        style={{ borderRadius: finish?.panel ?? 16 }}
      >
        {computers.map((pc, i) => (
          <Pressable
            key={pc.environmentId}
            accessibilityRole="button"
            onPress={() => onSelect(pc.environmentId)}
            className="min-h-20 flex-row items-center gap-3 px-4 py-4 active:bg-row-hover"
          >
            {i > 0 ? (
              <View className="absolute left-16 right-0 top-0 h-px bg-border-subtle" />
            ) : null}
            <SymbolView name={pc.icon} size={24} tintColorClassName="accent-primary-text" />
            <View className="min-w-0 flex-1 gap-1">
              <AppText className="font-t3-semibold text-base">{name(pc)}</AppText>
              <AppText className="text-xs text-foreground-secondary">
                {pc.connectionState === "connected"
                  ? "En línea"
                  : pc.connectionState === "connecting"
                    ? "Conectando…"
                    : "Sin conexión"}
              </AppText>
            </View>
            <SymbolView name="chevron.right" size={16} tintColorClassName="accent-icon-muted" />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}
