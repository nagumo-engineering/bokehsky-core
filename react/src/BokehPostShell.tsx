import {Component, type ErrorInfo, useCallback, useEffect, useRef, useState} from 'react'
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewProps,
  type ViewStyle,
} from 'react-native'
import {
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
  useIsProtectedDid,
  useIsPulsing,
  useTargetPenaltyScore,
} from './hooks'
import {useBokehMotionActions} from './motionActions'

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
 * Portable post chrome: stage badge, blur/collapse, engage capture.
 * Host apps may wrap this for design-system theming / logging.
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
  const {
    config,
    viewerDid,
    debugShift,
  } = useBokeh()
  const [revealed, setRevealed] = useState(false)

  const target = itemToSignalTarget(item)
  const penalty = useTargetPenaltyScore(target)
  const stage = penaltyToStage(penalty)
  const prevPenaltyRef = useRef(penalty)
  const isDeepRead = useIsDeepReadPending(item.uri)
  const pulsing = useIsPulsing(item.uri)
  const isMutual = useIsProtectedDid(target.authorDid)

  useEffect(() => {
    if (penalty > prevPenaltyRef.current) {
      setRevealed(false)
    }
    prevPenaltyRef.current = penalty
  }, [penalty])

  const isMine =
    item.isAuthor ??
    Boolean(viewerDid && target.authorDid && target.authorDid === viewerDid)
  const hasPenalty = penalty > 0 || pulsing

  const faded = stage >= 2 && !revealed
  const smoked = stage === 1 && !revealed
  const imageBlurRadius = faded ? 18 : smoked ? 6 : 0
  /*
   * Keep post chrome (like/repost/menu → Report) readable for Play UGC
   * discoverability. Severity lives in image blur + a top-biased overlay that
   * stops above the control row, not in near-invisible whole-row opacity.
   */
  const overlayIntensity = stage >= 3 && !revealed ? 28 : faded ? 16 : smoked ? 6 : 0
  /*
   * Never dim the whole row — PostControls (report menu) must stay at full
   * opacity for store UGC discoverability. Severity is image blur + overlay only.
   */
  const contentOpacity = 1
  /* Do not web-filter the whole tree — that would soft-blur Report/Mute UI. */
  const contentBlurPx = 0
  /** Reserve space so absolute blur does not sit over PostControls (~48–56px). */
  const controlsClearance = 56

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
      collapsed={stage >= 3 && !revealed}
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
     * Never mark collapsed for List skip logic — official controls must stay
     * mounted and touchable. Visual severity is opacity/blur only.
     */
    bokehCollapsed: '0',
  }

  return (
    <BokehHost
      dataSet={dataSet}
      style={styles.relative}
      onContextMenu={onDebugContextMenu}>
      <View
        pointerEvents="box-none"
        testID={`bokeh-post-stage-${stage}`}
        style={[
          styles.overflowHidden,
          {opacity: contentOpacity},
          contentBlurPx > 0 && webFilter(contentBlurPx),
          pulsing && styles.pulseBorder,
        ]}>
        <BokehImageBlurProvider blurRadius={imageBlurRadius}>
          {children}
        </BokehImageBlurProvider>
        {overlayIntensity > 0 && IS_NATIVE && NativeBlurView ? (
          <NativeBlurView
            intensity={overlayIntensity}
            tint="default"
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {zIndex: 1, bottom: controlsClearance},
            ]}
          />
        ) : null}
      </View>
      {debugHud}
    </BokehHost>
  )
}

/**
 * Stage chip + stepper for host layout (typically under the post avatar).
 * Not absolutely positioned — parent supplies column alignment.
 */
export function BokehFocusBadge({target: item}: {target: BokehItemTarget}) {
  const {config, viewerDid, nudgeFocusStage} = useBokeh()
  const {acknowledgeInterest} = useBokehMotionActions()
  const target = itemToSignalTarget(item)
  const targetRef = useRef(target)
  targetRef.current = target
  const penalty = useTargetPenaltyScore(target)
  const stage = penaltyToStage(penalty)

  const isMine =
    item.isAuthor ??
    Boolean(viewerDid && target.authorDid && target.authorDid === viewerDid)
  const show =
    Boolean(target.authorDid) && config.showFocusIndicator && !isMine

  const onStep = useCallback(
    async (delta: 1 | -1) => {
      const next = targetRef.current
      if (delta < 0) {
        acknowledgeInterest(next)
      }
      await nudgeFocusStage(next, delta)
    },
    [acknowledgeInterest, nudgeFocusStage],
  )

  if (!show) return null

  return <BokehFocusBadgeControls stage={stage} onStep={onStep} />
}

function BokehFocusBadgeControls({
  stage,
  onStep,
}: {
  stage: BokehStage
  onStep: (delta: 1 | -1) => void | Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const busyRef = useRef(false)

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

  const ignoreEngageProps =
    Platform.OS === 'web'
      ? ({dataSet: {bokehIgnoreEngage: '1'}} as Record<string, unknown>)
      : undefined

  return (
    <View pointerEvents="box-none" style={styles.badgeWrap}>
      <View
        {...ignoreEngageProps}
        onTouchStart={() => suppressBokehEngage()}
        onTouchStartCapture={() => suppressBokehEngage()}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Depth of field stage ${stage}`}
          accessibilityHint="Opens stage stepper"
          testID="bokeh-focus-badge"
          onPress={() => {
            suppressBokehEngage()
            setOpen((value: boolean) => !value)
          }}
          style={styles.badgeChip}>
          <StageDots stage={stage} />
        </Pressable>
        {open && (
          <View
            testID="bokeh-stage-stepper"
            onTouchStart={() => suppressBokehEngage()}
            style={styles.stepper}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Increase blur stage"
              testID="bokeh-stage-plus"
              disabled={stage >= 3}
              onPress={() => {
                suppressBokehEngage()
                runStep(1)
              }}
              style={[styles.stepBtn, stage >= 3 && styles.disabled]}>
              <Text style={styles.stepBtnText}>+</Text>
            </Pressable>
            <View style={styles.stepCenter}>
              <Text style={styles.stageLabel}>{stage}</Text>
              <StageDots stage={stage} vertical />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Decrease blur stage"
              testID="bokeh-stage-minus"
              disabled={stage <= 0}
              onPress={() => {
                suppressBokehEngage()
                runStep(-1)
              }}
              style={[styles.stepBtn, stage <= 0 && styles.disabled]}>
              <Text style={styles.stepBtnText}>−</Text>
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
}: {
  stage: BokehStage
  vertical?: boolean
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
              backgroundColor: active ? '#475569' : '#e2e8f0',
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
    borderLeftColor: '#3b82f6',
  },
  collapsedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#f1f5f9',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#cbd5e1',
  },
  mutedText: {flex: 1, fontSize: 14, color: '#64748b'},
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
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    opacity: 0.92,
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
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e2e8f0',
  },
  stepBtnText: {fontSize: 14, fontWeight: '700', lineHeight: 16, color: '#0f172a'},
  stepCenter: {alignItems: 'center', gap: 2},
  stageLabel: {fontSize: 11, fontWeight: '700', color: '#0f172a'},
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
