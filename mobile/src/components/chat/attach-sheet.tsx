import { useEffect, useRef } from "react";
import { Animated, Easing, Modal, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/components/ui";

/**
 * What the attach button opens, as WhatsApp's panel (owner, 4 Dec 2026 — it was an Android alert, which shows at most
 * three buttons, so it came up with no way out but tapping beside it): a sheet from the bottom with a tile for each
 * kind of file. Back, a tap above it or a swipe down closes it. A tile closes it at once and opens its picker — no
 * waiting on an animation first.
 */

export type AttachKind = "gallery" | "camera" | "document";

const TILES: { kind: AttachKind; label: string; icon: keyof typeof Ionicons.glyphMap; tint: string }[] = [
  { kind: "gallery", label: "Gallery", icon: "images", tint: "#3B6CF6" },
  { kind: "camera", label: "Camera", icon: "camera", tint: "#E5376B" },
  { kind: "document", label: "Document", icon: "document-text", tint: "#7B5CF5" },
];

const HIDDEN = 420;
/** Four a row as WhatsApp, or spread across when there are fewer. */
const TILE_WIDTH = `${100 / Math.min(4, TILES.length)}%` as const;

export function AttachSheet({ open, onPick, onClose }: { open: boolean; onPick: (kind: AttachKind) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const y = useRef(new Animated.Value(HIDDEN)).current;
  const shade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!open) return;
    y.setValue(HIDDEN);
    shade.setValue(0);
    Animated.parallel([
      Animated.timing(y, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(shade, { toValue: 1, duration: 220, useNativeDriver: true }),
    ]).start();
  }, [open, y, shade]);

  /** Slides away, then closes — for back, a tap above it and a swipe; a tile closes it at once instead. */
  const close = useRef(() => {});
  close.current = () => {
    Animated.parallel([
      Animated.timing(y, { toValue: HIDDEN, duration: 160, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(shade, { toValue: 0, duration: 160, useNativeDriver: true }),
    ]).start(() => onClose());
  };

  const drag = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 80 || g.vy > 0.8) close.current();
        else Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
      },
      onPanResponderTerminate: () => Animated.spring(y, { toValue: 0, useNativeDriver: true }).start(),
    }),
  ).current;

  return (
    <Modal transparent visible={open} animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => close.current()}>
      <Animated.View style={[StyleSheet.absoluteFill, s.shade, { opacity: shade }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => close.current()} accessibilityRole="button" accessibilityLabel="Close" />
      </Animated.View>
      <View style={s.bottom} pointerEvents="box-none">
        <Animated.View style={[s.sheet, { paddingBottom: 20 + insets.bottom, transform: [{ translateY: y }] }]} {...drag.panHandlers}>
          <View style={s.handle} />
          <View style={s.grid}>
            {TILES.map((t) => (
              <Pressable
                key={t.kind}
                accessibilityRole="button"
                accessibilityLabel={t.label}
                onPress={() => onPick(t.kind)}
                style={[s.tile, { width: TILE_WIDTH }]}
                android_ripple={{ color: "rgba(0,0,0,0.06)", borderless: true, radius: 44 }}
              >
                <View style={[s.circle, { borderColor: `${t.tint}33` }]}>
                  <Ionicons name={t.icon} size={26} color={t.tint} />
                </View>
                <Text style={s.label}>{t.label}</Text>
              </Pressable>
            ))}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  shade: { backgroundColor: "rgba(0,0,0,0.3)" },
  bottom: { flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 10, paddingHorizontal: 12, elevation: 12 },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.line, marginBottom: 18 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  tile: { alignItems: "center", paddingVertical: 8, gap: 8 },
  circle: { width: 64, height: 56, borderRadius: 28, borderWidth: 1.5, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
  label: { fontSize: 13, color: colors.muted },
});
