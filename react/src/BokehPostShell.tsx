import {
  Component,
  createContext,
  type ErrorInfo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
  type ViewProps,
  type ViewStyle,
} from 'react-native'
import {
  formatFocusPts,
  itemToSignalTarget,
  penaltyToStage,
  suppressBokehEngage,
  type BokehItemTarget,
  type BokehStage,
} from '@bokehsky/core'

import {useBokeh} from './BokehProvider'
import {BokehImageBlurProvider} from './BokehVisual'
import {
  useIsDeepReadPending,
  useIsPinnedUri,
  useIsProtectedDid,
  useIsPulsing,
  useTargetPenaltyScore,
} from './hooks'
import {useBokehMotionActions} from './motionActions'
import {
  clearPostRevealed,
  isPostRevealed,
  markPostRevealed,
  subscribeRevealedCache,
} from './revealedCache'

/**
 * Portable shell cannot import host ALF. Mirror contrast tokens via color scheme
 * so light / dark (and typical dim) stay readable without hardcoded light-only whites.
 */
function useBokehChromeColors() {
  const dark = useColorScheme() === 'dark'
  return useMemo(
    () =>
      dark
        ? {
            surface: '#1e293b',
            surfaceMuted: '#334155',
            border: '#475569',
            text: '#f8fafc',
            textMuted: '#94a3b8',
            dotActive: '#e2e8f0',
            dotIdle: '#475569',
            pulse: '#60a5fa',
            collapsedBg: 'rgba(148, 163, 184, 0.12)',
            collapsedBorder: 'rgba(148, 163, 184, 0.28)',
          }
        : {
            surface: '#ffffff',
            surfaceMuted: '#e2e8f0',
            border: '#cbd5e1',
            text: '#0f172a',
            textMuted: '#64748b',
            dotActive: '#475569',
            dotIdle: '#e2e8f0',
            pulse: '#3b82f6',
            collapsedBg: 'rgba(128, 128, 128, 0.08)',
            collapsedBorder: 'rgba(128, 128, 128, 0.22)',
          },
    [dark],
  )
}

type BokehWebHostProps = {
  dataSet?: Record<string, string | number | undefined>
  onContextMenu?: (e: {preventDefault: () => void; shiftKey?: boolean}) => void
}

type BokehHostProps = ViewProps & BokehWebHostProps

function BokehHost(props: BokehHostProps) {
  return <View {...(props as ViewProps)} />
}

function webFilter(blurPx: number): ViewStyle | undefined {
  if (Platform.OS !== 'web') return undefined
  return {filter: `blur(${blurPx}px)`} as ViewStyle
}

let NativeBlurView: React.ComponentType<{
  intensity: number
  tint?: string
  pointerEvents?: 'none' | 'box-none'
  style?: ViewStyle | ViewStyle[]
}> | null = null

try {
  // Optional peer — absent on hosts that skip expo-blur.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  NativeBlurView = require('expo-blur').BlurView
} catch {
  NativeBlurView = null
}

const IS_DEV = typeof __DEV__ !== 'undefined' ? __DEV__ : false
const IS_NATIVE = Platform.OS === 'ios' || Platform.OS === 'android'
const IS_WEB = Platform.OS === 'web'

type BokehShellChromeValue = {
  stage: BokehStage
  revealed: boolean
  smoked: boolean
  faded: boolean
  /** Stage ≥ 3 and not yet expanded — content replaced by compact bar. */
  collapsed: boolean
  /**
   * Penalties not yet hydrated from persistence — hide body to avoid a
   * clear → blur flash on cold start (session only).
   */
  pendingHydration: boolean
  pulsing: boolean
  contentOpacity: number
  contentBlurPx: number
  imageBlurRadius: number
  overlayIntensity: number
  /** Clear blur/opacity only (e.g. stage − stepper). */
  clearBlur: () => void
  /** Tap reveal / expand: clear mask and record positive interest. */
  reveal: () => void
}

const BokehShellChromeContext = createContext<BokehShellChromeValue | null>(
  null,
)

let warnedMissingShellChrome = false

function useBokehShellChrome() {
  return useContext(BokehShellChromeContext)
}

/**
 * Isolates shell chrome failures so a single post cannot tear down the feed.
 * On error, render plain children (bokeh disabled for that row).
 */
class BokehFeatureBoundary extends Component<
  {children: React.ReactNode; fallback: React.ReactNode},
  {hasError: boolean}
> {
  state = {hasError: false}

  static getDerivedStateFromError() {
    return {hasError: true}
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (IS_DEV) {
      console.warn('[bokeh] BokehPostShell error', error, info.componentStack)
    }
  }

  render() {
    if (this.state.hasError) return this.props.fallback
    return this.props.children
  }
}

/**
 * Portable post chrome: stage context, debug HUD.
 * Hosts wrap header/body/media with `BokehPostContent` and leave
 * PostControls / KnownLikers outside that tree so actions stay clear.
 */
export function BokehPostShell({
  target,
  children,
}: {
  target: BokehItemTarget
  children: React.ReactNode
}) {
  return (
    <BokehFeatureBoundary fallback={children}>
      <BokehPostShellInner target={target}>{children}</BokehPostShellInner>
    </BokehFeatureBoundary>
  )
}

function BokehPostShellInner({
  target: item,
  children,
}: {
  target: BokehItemTarget
  children: React.ReactNode
}) {
  const {config, viewerDid, debugShift, ready} = useBokeh()
  const {acknowledgeInterest} = useBokehMotionActions()
  const colors = useBokehChromeColors()
  const postUri = item.uri
  const revealed = useSyncExternalStore(
    subscribeRevealedCache,
    () => isPostRevealed(postUri),
    () => false,
  )

  const target = itemToSignalTarget(item)
  const targetRef = useRef(target)
  targetRef.current = target
  const featureOn = config.enabled
  const penalty = useTargetPenaltyScore(target, featureOn)
  /*
   * Guests cannot reveal or adjust stages — never apply blur from leftover
   * device penalties while logged out.
   */
  const hasSession = Boolean(viewerDid)
  /*
   * Until persistence hydrates the penalty store, scores read as 0 (clear).
   * Hide content for signed-in viewers so cold start never flashes clear → blur.
   * Master OFF skips the gate so official cells stay fully visible.
   */
  const pendingHydration = hasSession && !ready && featureOn
  const stage = hasSession ? penaltyToStage(penalty) : (0 as BokehStage)
  const prevPenaltyRef = useRef(penalty)
  const isDeepRead = useIsDeepReadPending(item.uri)
  const pulsingRaw = useIsPulsing(item.uri, featureOn)
  const pulsing = hasSession && pulsingRaw
  const isMutual = useIsProtectedDid(target.authorDid, featureOn)

  useEffect(() => {
    if (penalty > prevPenaltyRef.current) {
      clearPostRevealed(postUri)
    }
    prevPenaltyRef.current = penalty
  }, [penalty, postUri])

  /*
   * Temporary view only — never reset penalties (engageFocus). Score stays
   * until the user explicitly steps − or uses menu "Bring into focus".
   */
  const clearBlur = useCallback(() => {
    markPostRevealed(postUri)
  }, [postUri])

  const reveal = useCallback(() => {
    const next = targetRef.current
    markPostRevealed(postUri)
    acknowledgeInterest(next)
  }, [acknowledgeInterest, postUri])

  const isMine =
    item.isAuthor ??
    Boolean(viewerDid && target.authorDid && target.authorDid === viewerDid)
  const hasPenalty = penalty > 0 || pulsing

  /*
   * Stage visuals:
   * 1 smoke, 2 fade (masked content + tap-to-reveal),
   * 3 collapsed bar until expand (revealed).
   */
  const collapsed = !pendingHydration && stage >= 3 && !revealed
  const smoked = !pendingHydration && stage === 1 && !revealed
  const faded = !pendingHydration && stage === 2 && !revealed
  const imageBlurRadius = faded ? 18 : smoked ? 6 : 0
  const overlayIntensity = faded ? 16 : smoked ? 6 : 0
  const contentOpacity = faded ? 0.4 : smoked ? 0.82 : 1
  const contentBlurPx = faded ? 14 : smoked ? 4 : 0

  const chrome = useMemo<BokehShellChromeValue>(
    () => ({
      stage,
      revealed,
      smoked,
      faded,
      collapsed,
      pendingHydration,
      pulsing,
      contentOpacity,
      contentBlurPx,
      imageBlurRadius,
      overlayIntensity,
      clearBlur,
      reveal,
    }),
    [
      stage,
      revealed,
      smoked,
      faded,
      collapsed,
      pendingHydration,
      pulsing,
      contentOpacity,
      contentBlurPx,
      imageBlurRadius,
      overlayIntensity,
      clearBlur,
      reveal,
    ],
  )

  const showDebugHud = IS_DEV && config.showDebugHud

  const onDebugContextMenu =
    IS_WEB && showDebugHud
      ? (e: {preventDefault: () => void; shiftKey?: boolean}) => {
          e.preventDefault()
          debugShift(target.authorDid, e.shiftKey ? -30 : 30)
        }
      : undefined

  /*
   * Focus badge is not mounted here — hosts place `BokehFocusBadge` under the
   * avatar column so it does not overlap PostMeta timestamps / menus.
   */
  const debugHud = showDebugHud ? (
    <BokehDebugHud
      stage={stage}
      penalty={penalty}
      isMine={isMine}
      isMutual={isMutual}
      isDeepRead={isDeepRead}
      hasPenalty={hasPenalty}
      smoked={smoked}
      faded={faded}
      collapsed={collapsed}
      onPlus={() => debugShift(target.authorDid, 30)}
      onMinus={() => debugShift(target.authorDid, -30)}
    />
  ) : null

  const dataSet = {
    bokehStage: String(stage),
    bokehPenalty: String(Math.round(penalty * 10) / 10),
    bokehSmoked: smoked ? '1' : '0',
    bokehFaded: faded ? '1' : '0',
    /*
     * Visual collapse only — PostControls stay mounted outside
     * BokehPostContent so report / engage actions remain reachable.
     */
    bokehCollapsed: collapsed ? '1' : '0',
  }

  if (!config.enabled) {
    return <>{children}</>
  }

  return (
    <BokehShellChromeContext.Provider value={chrome}>
      <BokehHost
        dataSet={dataSet}
        style={styles.relative}
        onContextMenu={onDebugContextMenu}>
        <View
          pointerEvents="box-none"
          testID={`bokeh-post-stage-${stage}`}
          style={[
            styles.overflowHidden,
            pulsing && {
              borderLeftWidth: 3,
              borderLeftColor: colors.pulse,
            },
          ]}>
          {children}
        </View>
        {debugHud}
      </BokehHost>
    </BokehShellChromeContext.Provider>
  )
}

/**
 * Applies stage opacity / blur / image blur / native overlay to post content
 * only (meta, text, media). Hosts must keep PostControls / KnownLikers outside.
 * Stage ≥ 3 (unexpanded) renders a compact "Reduced post" bar instead of body.
 */
export function BokehPostContent({children}: {children: React.ReactNode}) {
  const chrome = useBokehShellChrome()
  const colors = useBokehChromeColors()
  const {uiCopy} = useBokeh()
  if (!chrome) {
    if (
      typeof __DEV__ !== 'undefined' &&
      __DEV__ &&
      !warnedMissingShellChrome
    ) {
      warnedMissingShellChrome = true
      console.warn(
        '[bokeh] BokehPostContent used outside BokehPostShell — blur/opacity/reveal are no-ops.',
      )
    }
    return <>{children}</>
  }

  const {
    smoked,
    faded,
    collapsed,
    pendingHydration,
    pulsing,
    contentOpacity,
    contentBlurPx,
    imageBlurRadius,
    overlayIntensity,
    reveal,
  } = chrome

  /*
   * Hold layout space but hide pixels until penalties hydrate — avoids a
   * readable clear flash before stage visuals apply.
   */
  if (pendingHydration) {
    return (
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID="bokeh-post-pending"
        style={styles.pendingContent}>
        {children}
      </View>
    )
  }

  if (collapsed) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={uiCopy.reducedPostA11y}
        testID="bokeh-post-collapsed"
        onPress={e => {
          ;(e as {stopPropagation?: () => void})?.stopPropagation?.()
          reveal()
        }}
        style={({pressed}) => [
          styles.collapsedRow,
          {
            backgroundColor: colors.collapsedBg,
            borderColor: colors.collapsedBorder,
            opacity: pressed ? 0.7 : 1,
          },
          pulsing && {borderLeftWidth: 3, borderLeftColor: colors.pulse},
        ]}>
        <Text style={[styles.mutedText, {color: colors.textMuted}]}>
          {uiCopy.reducedPost}
        </Text>
      </Pressable>
    )
  }

  const needsReveal = smoked || faded

  const body = (
    <View
      style={[
        styles.overflowHidden,
        {opacity: contentOpacity},
        contentBlurPx > 0 && webFilter(contentBlurPx),
      ]}>
      <BokehImageBlurProvider blurRadius={imageBlurRadius}>
        {needsReveal ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={uiCopy.blurredPostA11y}
            testID="bokeh-post-reveal"
            onPress={e => {
              /*
               * First tap while masked: reveal only. Block parent Link
               * (thread open) and child RichText links / mentions.
               */
              ;(e as {stopPropagation?: () => void})?.stopPropagation?.()
              reveal()
            }}>
            <View pointerEvents="none">{children}</View>
          </Pressable>
        ) : (
          children
        )}
      </BokehImageBlurProvider>
      {overlayIntensity > 0 && IS_NATIVE ? (
        NativeBlurView ? (
          <NativeBlurView
            intensity={overlayIntensity}
            tint="default"
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, {zIndex: 1}]}
          />
        ) : (
          /*
           * expo-blur absent: keep readability degradation via a solid dim
           * layer on top of contentOpacity (already applied on the wrapper).
           */
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                zIndex: 1,
                backgroundColor: `rgba(15, 23, 42, ${Math.min(0.55, overlayIntensity / 50)})`,
              },
            ]}
          />
        )
      ) : null}
    </View>
  )

  return body
}

/**
 * Stage chip + stepper for host layout (typically under the post avatar).
 * Not absolutely positioned — parent supplies column alignment.
 */
export function BokehFocusBadge({target: item}: {target: BokehItemTarget}) {
  const {config, viewerDid, nudgeFocusStage, togglePinnedPost} = useBokeh()
  const target = itemToSignalTarget(item)
  const targetRef = useRef(target)
  targetRef.current = target
  const featureOn = config.enabled
  const penalty = useTargetPenaltyScore(target, featureOn)
  const stage = penaltyToStage(penalty)
  const isSanctuary = useIsProtectedDid(target.authorDid, featureOn)
  const isPinned = useIsPinnedUri(target.postUri, featureOn)

  const isMine =
    item.isAuthor ??
    Boolean(viewerDid && target.authorDid && target.authorDid === viewerDid)
  const hasSession = Boolean(viewerDid)
  const show =
    Boolean(target.authorDid) &&
    featureOn &&
    config.showFocusIndicator &&
    hasSession &&
    !isMine &&
    !isSanctuary

  /*
   * Stepper only changes stage. Do not markPostRevealed here — that is reserved
   * for an explicit tap on the collapsed bar or blurred body (temporary clear).
   */
  const onStep = useCallback(
    async (delta: 1 | -1) => {
      await nudgeFocusStage(targetRef.current, delta)
    },
    [nudgeFocusStage],
  )

  const onQuickKeep = useCallback(async () => {
    await togglePinnedPost(targetRef.current, {reportError: true})
  }, [togglePinnedPost])

  if (!show) return null

  return (
    <BokehFocusBadgeControls
      stage={stage}
      penalty={penalty}
      isPinned={isPinned}
      onStep={onStep}
      enableLongPressKeep={config.quickKeepTrigger === 'badge_longpress'}
      onQuickKeep={onQuickKeep}
    />
  )
}

function BokehFocusBadgeControls({
  stage,
  penalty,
  isPinned,
  onStep,
  enableLongPressKeep,
  onQuickKeep,
}: {
  stage: BokehStage
  penalty: number
  isPinned: boolean
  onStep: (delta: 1 | -1) => void | Promise<void>
  enableLongPressKeep: boolean
  onQuickKeep: () => void | Promise<void>
}) {
  const colors = useBokehChromeColors()
  const [open, setOpen] = useState(false)
  const busyRef = useRef(false)
  const keepBusyRef = useRef(false)

  const runStep = (delta: 1 | -1) => {
    if (busyRef.current) return
    if (delta < 0 && stage <= 0) return
    if (delta > 0 && stage >= 3) return
    busyRef.current = true
    void (async () => {
      try {
        await onStep(delta)
      } finally {
        busyRef.current = false
      }
    })()
  }

  const runQuickKeep = () => {
    if (!enableLongPressKeep || keepBusyRef.current) return
    keepBusyRef.current = true
    setOpen(false)
    void (async () => {
      try {
        await onQuickKeep()
      } finally {
        keepBusyRef.current = false
      }
    })()
  }

  const ignoreEngageProps =
    Platform.OS === 'web'
      ? ({dataSet: {bokehIgnoreEngage: '1'}} as Record<string, unknown>)
      : undefined

  const surfaceBorder = {
    borderColor: colors.border,
    backgroundColor: colors.surface,
  }

  return (
    <View pointerEvents="box-none" style={styles.badgeWrap}>
      <View
        {...ignoreEngageProps}
        {...({
          onTouchStart: () => suppressBokehEngage(),
          onTouchStartCapture: () => suppressBokehEngage(),
        } as Record<string, unknown>)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Depth of field stage ${stage}`}
          accessibilityHint={
            enableLongPressKeep
              ? isPinned
                ? 'Opens stage stepper. Long press to remove post protection'
                : 'Opens stage stepper. Long press to protect this post'
              : 'Opens stage stepper'
          }
          testID="bokeh-focus-badge"
          delayLongPress={400}
          hitSlop={{top: 12, bottom: 14, left: 10, right: 14}}
          onPress={() => {
            suppressBokehEngage()
            setOpen((value: boolean) => !value)
          }}
          onLongPress={
            enableLongPressKeep
              ? () => {
                  suppressBokehEngage()
                  runQuickKeep()
                }
              : undefined
          }
          style={({pressed}) => [
            styles.badgeChip,
            surfaceBorder,
            isPinned && {
              borderColor: colors.text,
              opacity: pressed ? 0.85 : 1,
            },
            !isPinned && {opacity: pressed ? 0.7 : 0.92},
          ]}>
          <StageDots stage={isPinned ? 0 : stage} colors={colors} />
        </Pressable>
        {open && (
          <View
            testID="bokeh-stage-stepper"
            {...({
              onTouchStart: () => suppressBokehEngage(),
            } as Record<string, unknown>)}
            style={[styles.stepper, surfaceBorder]}>
            {/*
             * Focus-degree axis: + restores (stage↓ / less penalty), − deepens
             * blur (stage↑). Internal nudge still uses stage delta ±1.
             */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Restore focus"
              testID="bokeh-stage-plus"
              disabled={stage <= 0}
              hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
              onPress={() => {
                suppressBokehEngage()
                runStep(-1)
              }}
              style={({pressed}) => [
                styles.stepBtn,
                {backgroundColor: colors.surfaceMuted},
                stage <= 0 && styles.disabled,
                pressed && stage > 0 && {opacity: 0.7},
              ]}>
              <Text style={[styles.stepBtnText, {color: colors.text}]}>+</Text>
            </Pressable>
            <View style={styles.stepCenter}>
              <Text style={[styles.stageLabel, {color: colors.text}]}>
                {isPinned ? 0 : stage}
              </Text>
              <Text style={[styles.ptsLabel, {color: colors.textMuted}]}>
                {formatFocusPts(isPinned ? 0 : penalty)}
              </Text>
              <StageDots
                stage={isPinned ? 0 : stage}
                vertical
                colors={colors}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Deepen blur"
              testID="bokeh-stage-minus"
              disabled={stage >= 3}
              hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
              onPress={() => {
                suppressBokehEngage()
                runStep(1)
              }}
              style={({pressed}) => [
                styles.stepBtn,
                {backgroundColor: colors.surfaceMuted},
                stage >= 3 && styles.disabled,
                pressed && stage < 3 && {opacity: 0.7},
              ]}>
              <Text style={[styles.stepBtnText, {color: colors.text}]}>−</Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  )
}

function StageDots({
  stage,
  vertical = false,
  colors,
}: {
  stage: BokehStage
  vertical?: boolean
  colors: ReturnType<typeof useBokehChromeColors>
}) {
  const filled = stage
  return (
    <View
      style={[styles.dotsRow, vertical && styles.dotsCol]}
      accessibilityElementsHidden>
      {[0, 1, 2].map(i => {
        const active = i < filled
        return (
          <View
            key={i}
            style={{
              width: vertical ? 5 : 6,
              height: vertical ? 5 : 6,
              borderRadius: 3,
              backgroundColor: active ? colors.dotActive : colors.dotIdle,
            }}
          />
        )
      })}
    </View>
  )
}

function BokehDebugHud({
  stage,
  penalty,
  isMine,
  isMutual,
  isDeepRead,
  hasPenalty,
  smoked,
  faded,
  collapsed,
  onPlus,
  onMinus,
}: {
  stage: BokehStage
  penalty: number
  isMine: boolean
  isMutual: boolean
  isDeepRead: boolean
  hasPenalty: boolean
  smoked: boolean
  faded: boolean
  collapsed: boolean
  onPlus: () => void
  onMinus: () => void
}) {
  if (!IS_DEV) return null

  const flags = [
    isMine ? 'Mine' : null,
    isMutual ? 'Mutual' : null,
    isDeepRead ? 'DeepRead中' : null,
    hasPenalty ? 'Penalty' : null,
  ].filter(Boolean)
  const styleHint = collapsed
    ? 'collapse'
    : faded
      ? 'blur14'
      : smoked
        ? 'smoke'
        : 'clear'

  return (
    <View pointerEvents="box-none" testID="bokeh-debug-hud" style={styles.debugWrap}>
      <View style={styles.debugPanel}>
        <Text style={styles.debugTitle}>
          {`[Stage ${stage}]  Penalty: ${Math.round(penalty * 10) / 10}`}
        </Text>
        <Text style={styles.debugMeta}>
          {`Flags: [${flags.length ? flags.join(' / ') : '—'}]`}
        </Text>
        <Text style={styles.debugHint}>{`style=${styleHint}`}</Text>
        <View style={styles.debugBtns}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Debug penalty plus 30"
            onPress={(e: {stopPropagation: () => void}) => {
              e.stopPropagation()
              onPlus()
            }}
            style={[styles.hudBtn, {backgroundColor: '#334155'}]}>
            <Text style={styles.hudBtnText}>+30</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Debug penalty minus 30"
            onPress={(e: {stopPropagation: () => void}) => {
              e.stopPropagation()
              onMinus()
            }}
            style={[styles.hudBtn, {backgroundColor: '#1e293b'}]}>
            <Text style={styles.hudBtnText}>-30</Text>
          </Pressable>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  relative: {position: 'relative'},
  overflowHidden: {overflow: 'hidden'},
  pulseBorder: {
    borderLeftWidth: 3,
  },
  /*
   * Theme-agnostic wash; colors applied at render via useBokehChromeColors.
   * minHeight 48 meets 44dp+ tap targets.
   */
  collapsedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginVertical: 4,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  mutedText: {flex: 1, fontSize: 14},
  pendingContent: {opacity: 0},
  badgeWrap: {
    marginTop: 4,
    zIndex: 12,
    alignItems: 'center',
    width: '100%',
    maxWidth: 42,
  },
  badgeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 6,
    minHeight: 28,
    borderWidth: StyleSheet.hairlineWidth,
    width: 42,
  },
  /*
   * Vertical pill in-flow under the avatar chip — no absolute spill into
   * PostContent / PostControls (fits ~42dp avi column on 360dp devices).
   */
  stepper: {
    marginTop: 4,
    width: 42,
    flexDirection: 'column',
    alignItems: 'center',
    gap: 4,
    borderRadius: 21,
    paddingHorizontal: 4,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {fontSize: 14, fontWeight: '700', lineHeight: 16},
  stepCenter: {alignItems: 'center', gap: 2},
  stageLabel: {fontSize: 11, fontWeight: '700'},
  ptsLabel: {
    fontSize: 9,
    fontWeight: '600',
    lineHeight: 11,
    fontVariant: ['tabular-nums'],
  },
  disabled: {opacity: 0.35},
  dotsRow: {flexDirection: 'row', alignItems: 'center', gap: 3},
  dotsCol: {flexDirection: 'column', gap: 2},
  debugWrap: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    zIndex: 20,
    maxWidth: 200,
  },
  debugPanel: {
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    gap: 2,
  },
  debugTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#f8fafc',
    fontVariant: ['tabular-nums'],
  },
  debugMeta: {fontSize: 12, color: '#cbd5e1'},
  debugHint: {fontSize: 12, color: '#94a3b8'},
  debugBtns: {flexDirection: 'row', gap: 4, marginTop: 4},
  hudBtn: {paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4},
  hudBtnText: {fontSize: 12, fontWeight: '700', color: '#f8fafc'},
})
