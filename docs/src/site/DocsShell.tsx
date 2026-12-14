import { Link, useNavigation } from 'expo-router';
import { Head } from 'expo-router/head';
import type { PropsWithChildren } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type PressableProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { github, sitePaths, siteMetadata, type Page } from './siteRoutes';
import { colors, mono, pageStyles } from './theme';

const navItems = [
  ['docs', 'Docs'],
  ['demos', 'Demos'],
] as const;

function TopLevelLink({ item, ...props }: PressableProps & { item: 'docs' | 'demos' }) {
  const navigation = useNavigation();

  function selectPage() {
    const name = item === 'docs' ? 'index' : 'demos';
    const state = navigation.getState();
    if (!state || (state.routes.length === 1 && state.routes[0].name === name)) return;

    const existing = state.routes.find((route) => route.name === name);
    // Keep the destination as the only stack entry when switching sections.
    navigation.dispatch({
      type: 'RESET',
      target: state.key,
      payload: { ...state, index: 0, routes: [existing ?? { name }] },
    });
  }

  if (Platform.OS === 'web') {
    return (
      <Link href={sitePaths[item]} replace asChild>
        <Pressable {...props} accessibilityRole="link" />
      </Link>
    );
  }

  return <Pressable {...props} accessibilityRole="link" onPress={selectPage} />;
}

function Navigation({ page }: { page: Page }) {
  const currentPage = page === 'keyboard' ? 'demos' : page;

  return (
    <View role="banner" style={styles.header}>
      <View style={[pageStyles.width, styles.headerContent]}>
        <TopLevelLink item="docs" style={styles.brand}>
          <View accessible={false} style={styles.mark}>
            <View style={styles.markBack} />
            <View style={styles.markFront} />
          </View>
          <Text style={styles.wordmark}>@rnports/floating-ui</Text>
        </TopLevelLink>
        <View role="navigation" accessibilityLabel="Main navigation" style={styles.nav}>
          {navItems.map(([item, label]) => (
            <TopLevelLink
              key={item}
              item={item}
              aria-current={item === currentPage ? 'page' : undefined}
              accessibilityState={{ selected: item === currentPage }}
              style={styles.navItem}
            >
              <View style={[styles.navPill, currentPage === item && styles.activeOption]}>
                <Text style={[styles.navLabel, currentPage === item && styles.current]}>
                  {label}
                </Text>
              </View>
            </TopLevelLink>
          ))}
          <Link href={github} style={[styles.navLabel, styles.external]}>
            GitHub ↗
          </Link>
        </View>
      </View>
    </View>
  );
}

export default function DocsShell({ page, children }: PropsWithChildren<{ page: Page }>) {
  return (
    <SafeAreaView style={styles.screen}>
      {Platform.OS === 'web' && (
        <Head>
          <title>{siteMetadata(page).title}</title>
        </Head>
      )}
      <Navigation page={page} />
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  header: { borderBottomWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  headerContent: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    columnGap: 24,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    minHeight: 38,
    gap: 10,
  },
  mark: { width: 30, height: 30, borderRadius: 9, backgroundColor: colors.accent },
  markBack: {
    position: 'absolute',
    left: 5,
    bottom: 5,
    width: 10,
    height: 10,
    borderWidth: 1,
    borderColor: 'white',
    borderRadius: 2,
  },
  markFront: {
    position: 'absolute',
    right: 5,
    top: 5,
    width: 10,
    height: 10,
    borderRadius: 2,
    backgroundColor: 'white',
  },
  wordmark: { color: colors.ink, fontFamily: mono, fontWeight: '700', fontSize: 14 },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    flexGrow: 1,
    justifyContent: 'flex-end',
    columnGap: 4,
  },
  navItem: { minHeight: 44, justifyContent: 'center' },
  navPill: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 8 },
  navLabel: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  external: { minHeight: 44, paddingHorizontal: 9, paddingVertical: 12 },
  current: { color: colors.accent },
  activeOption: { backgroundColor: colors.soft },
});
