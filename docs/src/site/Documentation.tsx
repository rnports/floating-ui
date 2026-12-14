import { Link } from 'expo-router';
import { Fragment, useRef, useState, type ComponentRef, type PropsWithChildren } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  apiGroups,
  capabilities,
  installCommand,
  quickStart,
  upstream,
  webExample,
  webInstallCommand,
} from './content';
import { highlightCode, type Token } from './highlight';
import PlacementPreview from './PlacementPreview';
import { github, sitePaths } from './siteRoutes';
import { colors, mono, pageStyles } from './theme';

function InlineCode({ children }: PropsWithChildren) {
  return <Text style={{ fontFamily: mono }}>{children}</Text>;
}

function Strong({ children }: PropsWithChildren) {
  return <Text style={{ fontWeight: '700' }}>{children}</Text>;
}

const codeColors: Record<string, string> = {
  keyword: '#d6bbff',
  important: '#d6bbff',
  string: '#b8e6b6',
  'attr-value': '#b8e6b6',
  function: '#a9d8ff',
  tag: '#a9d8ff',
  'class-name': '#a9d8ff',
  number: '#ffcfaa',
  boolean: '#ffcfaa',
  'attr-name': '#ffcfaa',
  comment: '#bab0c8',
};

function renderToken(token: Token, key: number) {
  if (token.type === 'text') return <Fragment key={key}>{token.value}</Fragment>;
  if (token.type !== 'element') return null;

  const classes = token.properties.className;
  const color = Array.isArray(classes)
    ? classes.map((name) => codeColors[String(name)]).find(Boolean)
    : undefined;
  return (
    <Text key={key} style={color ? { color } : undefined}>
      {token.children.map(renderToken)}
    </Text>
  );
}

function CodeBlock({
  label,
  language,
  children,
}: {
  label: string;
  language: 'tsx' | 'bash';
  children: string;
}) {
  return (
    <View testID="docs-code-block" style={styles.codeBlock}>
      <Text style={styles.codeLabel}>{label}</Text>
      <ScrollView horizontal>
        <Text selectable style={styles.code}>
          {highlightCode(children, language).map(renderToken)}
        </Text>
      </ScrollView>
    </View>
  );
}

function Paragraph({ children }: PropsWithChildren) {
  return <Text style={pageStyles.body}>{children}</Text>;
}

function Subsection({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.subsection}>
      <Text role="heading" aria-level={3} style={styles.subheading}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function ComparisonTable() {
  const mark = (supported: boolean) => (
    <Text accessibilityLabel={supported ? 'Supported' : 'Not built in'}>
      {supported ? '✅' : '❌'}
    </Text>
  );

  return (
    <>
      <Paragraph>
        {'Both packages use Floating UI Core. This table compares the built-in features of '}
        <InlineCode>@floating-ui/react-native@0.10.10</InlineCode>
        {' with those of this library.'}
      </Paragraph>
      <ScrollView horizontal style={styles.tableFrame} contentContainerStyle={styles.tableContent}>
        <View role="table" accessibilityLabel="Feature comparison" style={styles.table}>
          <View role="row" style={[styles.row, styles.tableHeader]}>
            <Text role="columnheader" style={[styles.cell, styles.columnHeading, styles.feature]}>
              Feature
            </Text>
            <Text role="columnheader" style={[styles.cell, styles.columnHeading]}>
              @rnports/floating-ui
            </Text>
            <Text role="columnheader" style={[styles.cell, styles.columnHeading]}>
              @floating-ui/react-native
            </Text>
          </View>
          {capabilities.map(([id, label, official, ours]) => (
            <View key={id} role="row" style={styles.row}>
              <Text role="rowheader" style={[styles.cell, styles.feature]}>
                {label}
              </Text>
              <View role="cell" style={styles.cell}>
                {mark(ours)}
                {id === 'expoGo' && <Text style={pageStyles.body}>Development build required</Text>}
              </View>
              <View role="cell" style={styles.cell}>
                {mark(official)}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
      <Paragraph>
        {'Keyboard avoidance requires '}
        <InlineCode>autoUpdate</InlineCode>
        {' and '}
        <InlineCode>flip()</InlineCode>
        {' or '}
        <InlineCode>shift()</InlineCode>
        {'. iOS covers full-width docked keyboards. Android uses the system IME insets.'}
      </Paragraph>
    </>
  );
}

const sections = [
  ['installation', 'Installation'],
  ['quick-start', 'Quick start'],
  ['comparison', 'Feature comparison'],
  ['api', 'API reference'],
  ['platforms', 'Platform differences'],
] as const;
type Section = (typeof sections)[number][0];

export default function Documentation() {
  const [wideHero, setWideHero] = useState(false);
  const [draggingPreview, setDraggingPreview] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const sectionOffsets = useRef<Partial<Record<Section, number>>>({});
  const [showWeb, setShowWeb] = useState(false);

  function jumpTo(section: Section) {
    scroll.current?.scrollTo({ y: sectionOffsets.current[section] ?? 0 });
  }

  function sectionLayout(section: Section) {
    return ({ nativeEvent }: import('react-native').LayoutChangeEvent) => {
      sectionOffsets.current[section] = nativeEvent.layout.y;
    };
  }

  return (
    <ScrollView
      ref={scroll}
      role="main"
      nativeID="main-content"
      scrollEnabled={Platform.OS === 'web' || !draggingPreview}
      contentContainerStyle={pageStyles.width}
    >
      <View
        onLayout={({ nativeEvent }) => setWideHero(nativeEvent.layout.width >= 830)}
        style={[styles.hero, wideHero && styles.wideHero]}
      >
        <View style={[styles.heroColumn, styles.heroCopy]}>
          <Text
            role="heading"
            aria-level={1}
            style={[styles.heroTitle, wideHero && styles.wideTitle]}
          >
            {'Floating UI'}
            {'\n'}
            <Text style={[styles.heroSubtitle, wideHero && styles.wideSubtitle]}>
              for React Native
            </Text>
          </Text>
          <Text style={[pageStyles.intro, styles.heroIntro]}>
            A React Native port of Floating UI that follows the official upstream positioning API
            and behavior. iOS and Android use native measurement and observers. Web uses the
            official React DOM implementation.
          </Text>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => jumpTo('quick-start')}
              style={({ pressed }) => [styles.action, styles.primary, pressed && styles.pressed]}
            >
              <Text style={styles.primaryText}>Quick start ↘</Text>
            </Pressable>
            <Link href={sitePaths.demos} asChild>
              <Pressable style={styles.action}>
                <Text style={styles.actionText}>Browse demos →</Text>
              </Pressable>
            </Link>
          </View>
        </View>
        <View style={styles.heroColumn}>
          <PlacementPreview onDraggingChange={setDraggingPreview} />
        </View>
      </View>
      <View role="navigation" accessibilityLabel="On this page" style={styles.outline}>
        <Text style={styles.outlineLabel}>On this page</Text>
        <View style={styles.outlineItems}>
          {sections.map(([name, title]) => (
            <Pressable
              key={name}
              accessibilityRole="button"
              onPress={() => jumpTo(name)}
              style={styles.outlineLink}
            >
              <Text style={styles.outlineText}>{title}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View nativeID="installation" style={styles.section} onLayout={sectionLayout('installation')}>
        <Text role="heading" aria-level={2} style={styles.heading}>
          Installation
        </Text>
        <Subsection title="React Native">
          <CodeBlock label="Install for iOS and Android" language="bash">
            {installCommand}
          </CodeBlock>
          <Paragraph>
            Update CocoaPods dependencies on iOS, then rebuild the app on each native platform you
            target.
          </Paragraph>
        </Subsection>
        <Subsection title="Expo">
          <Paragraph>
            {'Use a development build that includes the native module. Run '}
            <InlineCode>npx expo run:ios</InlineCode>
            {' or '}
            <InlineCode>npx expo run:android</InlineCode>
            {' from your app directory. Expo Go does not include this module.'}
          </Paragraph>
        </Subsection>
        <Subsection title="Web">
          <CodeBlock label="Install for web" language="bash">
            {webInstallCommand}
          </CodeBlock>
          <Paragraph>
            {'Use matching versions of '}
            <InlineCode>react</InlineCode>
            {' and '}
            <InlineCode>react-dom</InlineCode>
            {' in your app. Keep importing the positioning APIs from '}
            <InlineCode>@rnports/floating-ui</InlineCode>
            {'.'}
          </Paragraph>
        </Subsection>
      </View>
      <View nativeID="quick-start" style={styles.section} onLayout={sectionLayout('quick-start')}>
        <Text role="heading" aria-level={2} style={styles.heading}>
          Quick start
        </Text>
        <Paragraph>
          {'Attach the callback refs to measurable host views. Set '}
          <InlineCode>{'collapsable={false}'}</InlineCode>
          {' on native '}
          <InlineCode>View</InlineCode>
          {' elements to keep the nodes needed for measurement.'}
        </Paragraph>
        <CodeBlock label="AnchoredPopover.tsx · React Native" language="tsx">
          {quickStart}
        </CodeBlock>
        <Paragraph>
          <Strong>Compute the position.</Strong> <InlineCode>offset(8)</InlineCode>
          {' adds spacing, '}
          <InlineCode>flip()</InlineCode>
          {' tries another side, and '}
          <InlineCode>shift()</InlineCode>
          {' reduces overflow while keeping the current side.'}
        </Paragraph>
        <Paragraph>
          <Strong>Wait for the first position.</Strong>
          {' Apply '}
          <InlineCode>floatingStyles</InlineCode>
          {' and show the popover once '}
          <InlineCode>isPositioned</InlineCode>
          {' is true.'}
        </Paragraph>
        <Paragraph>
          <Strong>Track changes.</Strong> <InlineCode>whileElementsMounted: autoUpdate</InlineCode>
          {' subscribes after both elements mount and cleans up when either unmounts.'}
        </Paragraph>
        <View style={styles.note}>
          <Subsection title="Interaction and accessibility">
            <Paragraph>
              The example button toggles the popover. In production, handle dismissal, focus, and
              accessibility semantics appropriate to the type of floating element.
            </Paragraph>
          </Subsection>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showWeb }}
          onPress={() => setShowWeb((visible) => !visible)}
          style={styles.outlineLink}
        >
          <Text style={pageStyles.link}>Show the Web example {showWeb ? '▴' : '▾'}</Text>
        </Pressable>
        {showWeb && (
          <>
            <Paragraph>
              {'On Web, use DOM refs and CSS styles with the same '}
              <InlineCode>@rnports/floating-ui</InlineCode>
              {' import.'}
            </Paragraph>
            <CodeBlock label="PositionedLabel.tsx · Web" language="tsx">
              {webExample}
            </CodeBlock>
          </>
        )}
      </View>
      <View nativeID="comparison" style={styles.section} onLayout={sectionLayout('comparison')}>
        <Text role="heading" aria-level={2} style={styles.heading}>
          Feature comparison
        </Text>
        <ComparisonTable />
      </View>
      <View nativeID="api" style={styles.section} onLayout={sectionLayout('api')}>
        <Text role="heading" aria-level={2} style={styles.heading}>
          API reference
        </Text>
        <Paragraph>
          The function names link to the upstream Floating UI reference. React Native behavior is
          covered in the next section.
        </Paragraph>
        {apiGroups.map(({ title, entries }) => (
          <Subsection key={title} title={title}>
            {entries.map(({ name, description }) => (
              <View key={name} style={styles.apiEntry}>
                <Link
                  href={`${upstream}/${name.toLowerCase()}`}
                  style={[pageStyles.link, styles.apiName]}
                >
                  {name} ↗
                </Link>
                <Text style={pageStyles.body}>{description}</Text>
              </View>
            ))}
          </Subsection>
        ))}
      </View>
      <View nativeID="platforms" style={styles.section} onLayout={sectionLayout('platforms')}>
        <Text role="heading" aria-level={2} style={styles.heading}>
          Platform differences
        </Text>
        <Subsection title="Observation and keyboards">
          <Paragraph>
            {'Native '}
            <InlineCode>autoUpdate</InlineCode>
            {
              ' tracks ancestor scrolling, resizes, and layout changes by default. A full-width docked iOS keyboard or the Android IME changes the available window area. Pair '
            }
            <InlineCode>autoUpdate</InlineCode>
            {' with '}
            <InlineCode>flip()</InlineCode>
            {' or '}
            <InlineCode>shift()</InlineCode>
            {' to reposition around it. Set '}
            <InlineCode>animationFrame: true</InlineCode>
            {' to track continuous transforms.'}
          </Paragraph>
        </Subsection>
        <Subsection title="Portals and clipping">
          <Paragraph>
            {
              'The reference and floating element must share a native window. Clipping ancestors and the available window area determine the default clipping region. Pass a rectangle in window coordinates to override '
            }
            <InlineCode>boundary</InlineCode>
            {' or '}
            <InlineCode>rootBoundary</InlineCode>
            {'.'}
          </Paragraph>
        </Subsection>
        <Subsection title="Virtual references">
          <Paragraph>
            {'On native platforms, '}
            <InlineCode>getBoundingClientRect()</InlineCode>
            {' returns window coordinates in logical pixels. Use '}
            <InlineCode>contextElement</InlineCode>
            {' to associate a real host view for clipping and observation.'}
          </Paragraph>
        </Subsection>
        <Subsection title="Browser behavior">
          <Paragraph>
            {'Web uses the official '}
            <InlineCode>@floating-ui/react-dom</InlineCode>
            {
              ' implementation. Element types, boundary options, and positioning strategies follow the upstream DOM API.'
            }
          </Paragraph>
        </Subsection>
        <View style={styles.actions}>
          <Link href={sitePaths.demos} style={pageStyles.link}>
            Browse demos →
          </Link>
          <Link
            href={`${github}/blob/main/packages/floating-ui/README.md#native-positioning-conventions`}
            style={pageStyles.link}
          >
            Project README ↗
          </Link>
        </View>
      </View>
      <View role="contentinfo" style={[styles.section, styles.actions]}>
        <Text style={styles.apiName}>@rnports/floating-ui</Text>
        <Link href={github} style={pageStyles.link}>
          Source code ↗
        </Link>
        <Link href={`${upstream}/getting-started`} style={pageStyles.link}>
          Upstream docs ↗
        </Link>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  hero: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingTop: 34,
    paddingBottom: 30,
    gap: 26,
  },
  wideHero: { paddingTop: 62, paddingBottom: 54, gap: 38 },
  heroColumn: { flexBasis: 340, flexGrow: 1, flexShrink: 1, minWidth: 0, maxWidth: '100%' },
  heroCopy: { gap: 18 },
  heroIntro: { maxWidth: 490 },
  heroTitle: {
    color: colors.ink,
    fontSize: 48,
    lineHeight: 53,
    fontWeight: '800',
    letterSpacing: -2,
  },
  wideTitle: { fontSize: 70, lineHeight: 73, letterSpacing: -3.6 },
  heroSubtitle: { color: colors.accent, fontSize: 32, fontWeight: '700', letterSpacing: -1.2 },
  wideSubtitle: { fontSize: 44, letterSpacing: -1.8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  action: {
    minHeight: 46,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    backgroundColor: colors.surface,
  },
  primary: { backgroundColor: colors.accent, borderColor: colors.accent },
  primaryText: { color: 'white', fontWeight: '700', fontSize: 15 },
  actionText: { color: colors.ink, fontWeight: '700', fontSize: 15 },
  pressed: { opacity: 0.78 },
  outline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 16,
    paddingHorizontal: 15,
    paddingVertical: 7,
    marginBottom: 26,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  outlineLabel: { color: colors.muted, fontFamily: mono, fontWeight: '600', fontSize: 12 },
  outlineItems: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, flexShrink: 1 },
  outlineLink: { minHeight: 44, justifyContent: 'center' },
  outlineText: { color: colors.accent, fontWeight: '600', fontSize: 14 },
  section: { paddingVertical: 32, gap: 16, borderTopWidth: 1, borderColor: colors.line },
  heading: { color: colors.ink, fontSize: 32, fontWeight: '800', letterSpacing: -0.9 },
  subsection: { gap: 8 },
  subheading: { color: colors.ink, fontSize: 17, fontWeight: '700' },
  codeBlock: { backgroundColor: colors.panel, borderRadius: 12, overflow: 'hidden' },
  codeLabel: {
    color: colors.onPanel,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderColor: colors.panelLine,
    fontSize: 12,
    fontFamily: mono,
  },
  code: { color: colors.onPanel, fontFamily: mono, fontSize: 13, lineHeight: 21, padding: 16 },
  note: { padding: 16, borderRadius: 10, backgroundColor: colors.soft },
  tableFrame: { borderWidth: 1, borderColor: colors.line, borderRadius: 12 },
  tableContent: { flexGrow: 1, backgroundColor: colors.surface },
  table: { flexGrow: 1 },
  row: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  tableHeader: { backgroundColor: colors.soft },
  cell: { width: 162, flexGrow: 1, padding: 12, color: colors.ink, fontSize: 13 },
  columnHeading: { color: colors.accent, fontWeight: '700' },
  feature: { width: 210, flexGrow: 2 },
  apiEntry: { borderTopWidth: 1, borderColor: colors.line, paddingTop: 7 },
  apiName: { fontFamily: mono },
});
