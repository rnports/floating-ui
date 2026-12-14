import { Platform, StyleSheet } from 'react-native';

export const colors = {
  paper: '#f8f9fd',
  surface: '#ffffff',
  ink: '#14182b',
  muted: '#505971',
  accent: '#4e3bc2',
  line: '#dfe3ee',
  soft: '#efedff',
  grid: '#e5e7f3',
  panel: '#171b30',
  panelLine: '#363e58',
  onPanel: '#f2f3ff',
};

export const mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

export const pageStyles = StyleSheet.create({
  width: { width: '92%', maxWidth: 1152, alignSelf: 'center' },
  title: {
    color: colors.ink,
    fontSize: 40,
    lineHeight: 46,
    fontWeight: '800',
    letterSpacing: -1.6,
  },
  intro: { color: colors.muted, fontSize: 16, lineHeight: 26, maxWidth: 600 },
  body: { color: colors.muted, fontSize: 15, lineHeight: 25 },
  link: { color: colors.accent, fontWeight: '700' },
});
