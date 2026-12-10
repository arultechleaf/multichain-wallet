import { Feather } from '@expo/vector-icons';
import { ReactNode, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { colors } from '../constants/theme';

const SIZE = 132; // stage height for the plane + check

/**
 * Send success animation:
 * 1. a paper plane lifts off, banks, and flies away up-right leaving a dotted trail,
 * 2. a green check pops in with a ring burst,
 * 3. `children` (amount, address, hash) fade and slide up.
 */
export function SentAnimation({ children }: { children?: ReactNode }) {
  const fly = useRef(new Animated.Value(0)).current; // 0 → 1: plane flight
  const pop = useRef(new Animated.Value(0)).current; // 0 → 1: check appears
  const ring = useRef(new Animated.Value(0)).current; // 0 → 1: ring burst
  const info = useRef(new Animated.Value(0)).current; // 0 → 1: details appear

  useEffect(() => {
    Animated.sequence([
      Animated.delay(150),
      Animated.timing(fly, { toValue: 1, duration: 1100, easing: Easing.bezier(0.5, 0, 0.75, 0.4), useNativeDriver: true }),
      Animated.parallel([
        Animated.spring(pop, { toValue: 1, friction: 5, tension: 120, useNativeDriver: true }),
        Animated.timing(ring, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(info, { toValue: 1, duration: 450, delay: 150, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]).start();
  }, [fly, pop, ring, info]);

  // Plane: small lift and back-off first, then a curved launch up and to the right.
  const planeX = fly.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, -14, 230] });
  const planeY = fly.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 8, -260] });
  const planeRot = fly.interpolate({ inputRange: [0, 0.2, 1], outputRange: ['0deg', '-8deg', '12deg'] });
  const planeScale = fly.interpolate({ inputRange: [0, 0.2, 1], outputRange: [1, 1.05, 0.55] });
  const planeOpacity = fly.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] });

  // Trail dots: appear behind the plane as it passes, then fade.
  const dots = [0.35, 0.5, 0.65, 0.8].map((at, i) => ({
    key: i,
    x: 230 * ((at - 0.2) / 0.8) - 14,
    y: -260 * ((at - 0.2) / 0.8) + 8,
    opacity: fly.interpolate({ inputRange: [at - 0.05, at, Math.min(at + 0.25, 1)], outputRange: [0, 0.8, 0], extrapolate: 'clamp' }),
  }));

  return (
    <View style={s.wrap}>
      <View style={s.stage}>
        {/* Soft glow behind the plane */}
        <Animated.View style={[s.glow, { opacity: fly.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0.4, 0] }) }]} />

        {dots.map((d) => (
          <Animated.View key={d.key} style={[s.dot, { opacity: d.opacity, transform: [{ translateX: d.x }, { translateY: d.y }] }]} />
        ))}

        <Animated.View
          style={{
            position: 'absolute',
            opacity: planeOpacity,
            transform: [{ translateX: planeX }, { translateY: planeY }, { rotate: planeRot }, { scale: planeScale }],
          }}
        >
          <View style={s.plane}>
            <Feather name="send" size={34} color={colors.onPrimary} />
          </View>
        </Animated.View>

        {/* Ring burst */}
        <Animated.View
          style={[s.ring, {
            opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
            transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.8] }) }],
          }]}
        />

        {/* Check */}
        <Animated.View style={[s.check, { opacity: pop, transform: [{ scale: pop }] }]}>
          <Feather name="check" size={40} color="#fff" />
        </Animated.View>
      </View>

      <Animated.View
        style={{ alignItems: 'center', gap: 8, opacity: info, transform: [{ translateY: info.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 18, paddingVertical: 24 },
  stage: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: colors.tint },
  plane: {
    width: 76, height: 76, borderRadius: 24, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
    shadowColor: colors.primary, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  dot: { position: 'absolute', width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
  ring: { position: 'absolute', width: 96, height: 96, borderRadius: 48, borderWidth: 3, borderColor: colors.success },
  check: {
    width: 88, height: 88, borderRadius: 44, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center',
    shadowColor: colors.success, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
});
