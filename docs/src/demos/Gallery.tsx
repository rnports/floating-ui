import { Link } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { sitePaths } from '../site/siteRoutes';
import { colors, pageStyles } from '../site/theme';
import { LayoutDemo, OffsetDemo } from './AnchorDemos';
import InlineDemo from './InlineDemo';
import PlacementDemo from './PlacementDemo';
import { ScrollDemo } from './ScrollDemos';
import { DemoCard } from './ui';
import VirtualDemo from './VirtualDemo';

const demoCards = [
  <PlacementDemo key="placement" />,
  <ScrollDemo key="shift" mode="shift" />,
  <ScrollDemo key="flip" mode="flip" />,
  <ScrollDemo key="size" mode="size" />,
  <ScrollDemo key="arrow" mode="arrow" />,
  <OffsetDemo key="offset" />,
  <ScrollDemo key="auto" mode="auto" />,
  <ScrollDemo key="hide" mode="hide" />,
  <LayoutDemo key="layout" />,
  <VirtualDemo key="virtual" />,
  <InlineDemo key="inline" />,
];

export default function Gallery() {
  const [width, setWidth] = useState(0);
  const columnWidth = width >= 1078 ? '33.3333%' : width >= 678 ? '50%' : '100%';

  return (
    <ScrollView style={styles.screen}>
      <View role="main" nativeID="main-content" style={[pageStyles.width, styles.content]}>
        <View style={styles.header}>
          <Text role="heading" aria-level={1} style={pageStyles.title}>
            Floating UI Demos
          </Text>
          <Text style={pageStyles.intro}>
            Pick a placement or scroll a demo to see how popovers follow their anchors and stay
            within bounds.
          </Text>
        </View>
        <View
          style={styles.grid}
          onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        >
          {demoCards.map((demo) => (
            <View key={demo.key} style={[styles.cell, { width: columnWidth }]}>
              {demo}
            </View>
          ))}
          <View style={[styles.cell, { width: columnWidth }]}>
            <DemoCard
              title="Keyboard"
              description="Open the on-screen keyboard to see how the popover moves out of its way."
            >
              <Link href={sitePaths.keyboard} style={styles.link}>
                Open keyboard demo →
              </Link>
            </DemoCard>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingBottom: 40 },
  header: { paddingTop: 34, paddingBottom: 26, gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -8 },
  cell: { paddingHorizontal: 8, paddingBottom: 16 },
  link: {
    alignSelf: 'flex-start',
    paddingVertical: 13,
    fontSize: 15,
    fontWeight: '700',
    color: colors.accent,
  },
});
