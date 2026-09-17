import {useRef} from 'react'
import {Platform, View, type GestureResponderEvent} from 'react-native'
import {isBokehEngageSuppressed} from '@bokehsky/core'

const TAP_MOVE_PX = 14
const TAP_MAX_MS = 750
const ENGAGE_DEBOUNCE_MS = 450

type TouchOrigin = {
  x: number
  y: number
  t: number
}

/**
 * Captures intentional in-card taps and calls `onEngage` without leaf hooks.
 * Used to temporarily reveal blurred post content.
 */
export function BokehEngageCapture({
  onEngage,
  children,
}: {
  onEngage: () => void
  children: React.ReactNode
}) {
  const originRef = useRef<TouchOrigin | null>(null)
  const lastEngageAtRef = useRef(0)

  const fireEngage = () => {
    if (isBokehEngageSuppressed()) return
    const now = Date.now()
    if (now - lastEngageAtRef.current < ENGAGE_DEBOUNCE_MS) return
    lastEngageAtRef.current = now
    onEngage()
  }

  const onTouchStartCapture = (e: GestureResponderEvent) => {
    const touch = e.nativeEvent.touches[0]
    if (!touch) return
    originRef.current = {
      x: touch.pageX,
      y: touch.pageY,
      t: Date.now(),
    }
  }

  const onTouchEndCapture = (e: GestureResponderEvent) => {
    const origin = originRef.current
    originRef.current = null
    if (!origin) return
    const touch = e.nativeEvent.changedTouches[0]
    if (!touch) return
    if (Date.now() - origin.t > TAP_MAX_MS) return
    if (
      Math.abs(touch.pageX - origin.x) > TAP_MOVE_PX ||
      Math.abs(touch.pageY - origin.y) > TAP_MOVE_PX
    ) {
      return
    }
    fireEngage()
  }

  const onClickCapture = (e: {target?: {closest?: (sel: string) => unknown} | null}) => {
    const target = e.target
    if (target?.closest?.('[data-bokeh-ignore-engage="1"]')) {
      return
    }
    fireEngage()
  }

  const webProps =
    Platform.OS === 'web'
      ? ({onClickCapture} as Record<string, unknown>)
      : undefined

  /*
   * Capture-phase touch props are valid on RN hosts but not always present in
   * the portable package's ViewProps typings.
   */
  const captureProps = {
    onTouchStartCapture,
    onTouchEndCapture,
    ...webProps,
  } as Record<string, unknown>

  return <View {...captureProps}>{children}</View>
}
