import type { PropsWithChildren } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '../site/theme';

export function DemoCard({
  title,
  description,
  children,
}: PropsWithChildren<{
  title: string;
  description?: string;
}>) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHeading}>
        <Text role="heading" aria-level={2} style={styles.title}>
          {title}
        </Text>
        {description && <Text style={styles.description}>{description}</Text>}
      </View>
      {children}
    </View>
  );
}

export function DemoWindow({ hint, children }: PropsWithChildren<{ hint: string }>) {
  return (
    <View style={styles.window}>
      <View style={styles.bar}>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      {children}
    </View>
  );
}

export function Choice<T extends string | number>({
  values,
  selected,
  onChange,
  label = String,
}: {
  values: readonly T[];
  selected: T;
  onChange: (value: T) => void;
  label?: (value: T) => string;
}) {
  return (
    <View style={styles.choices}>
      {values.map((value) => (
        <Pressable
          key={value}
          accessibilityRole="button"
          accessibilityState={{ selected: value === selected }}
          onPress={() => onChange(value)}
          style={({ pressed }) => [
            styles.choice,
            value === selected && styles.selected,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.choiceLabel, value === selected && styles.selectedLabel]}>
            {label(value)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export const demoStyles = StyleSheet.create({
  stage: { height: 228, overflow: 'hidden', backgroundColor: colors.paper },
  anchor: {
    width: 80,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  anchorLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
  },
  popover: {
    borderRadius: 6,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  popoverLabel: { fontSize: 12, fontWeight: '700', color: '#fff', textAlign: 'center' },
  concealed: { opacity: 0 },
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
    padding: 14,
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  cardHeading: { gap: 4 },
  title: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: colors.ink,
  },
  description: { fontSize: 14, lineHeight: 21, minHeight: 42, color: colors.muted },
  window: { borderRadius: 10, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  bar: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 11,
    paddingVertical: 5,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  hint: { fontSize: 12, lineHeight: 17, color: colors.muted },
  choices: { flexDirection: 'row', flexWrap: 'wrap', maxWidth: '100%', gap: 6 },
  choice: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  selected: { borderColor: colors.accent, backgroundColor: colors.soft },
  pressed: { opacity: 0.75 },
  choiceLabel: {
    textAlign: 'center',
    color: colors.ink,
    fontWeight: '700',
    fontSize: 13,
  },
  selectedLabel: { color: colors.accent },
});
