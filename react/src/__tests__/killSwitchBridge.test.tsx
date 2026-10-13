import {Component} from 'react'
import {Text, View} from 'react-native'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals'
import {act, render, screen, waitFor} from '@testing-library/react-native'

import {
  __resetBokehKillSwitchForTests,
  isBokehRuntimeKilled,
  killBokehRuntime,
} from '@bokehsky/core'
import {
  BokehFeedBridge,
  type BokehFeedBridgeErrorBoundaryProps,
  type BokehFeedBridgeHost,
} from '@bokehsky/react'

jest.mock('react-native-reanimated', () => ({
  useSharedValue: (init: number) => ({value: init}),
}))

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: never[]) => unknown, ...args: never[]) => {
    fn(...args)
  },
}))

/**
 * Minimal host ErrorBoundary matching the FeedBridge DI contract.
 */
class TestErrorBoundary extends Component<
  BokehFeedBridgeErrorBoundaryProps,
  {error: Error | null}
> {
  state: {error: Error | null} = {error: null}

  static getDerivedStateFromError(error: Error) {
    return {error}
  }

  render() {
    if (this.state.error) {
      return this.props.renderError?.(this.state.error) ?? null
    }
    return this.props.children
  }
}

describe('BokehFeedBridge kill-switch degradation', () => {
  let scrollProviderMounts: number

  beforeEach(() => {
    __resetBokehKillSwitchForTests()
    scrollProviderMounts = 0
  })

  afterEach(() => {
    __resetBokehKillSwitchForTests()
  })

  function createHost(options?: {throwInScrollProvider?: boolean}): BokehFeedBridgeHost {
    return {
      ScrollProvider: ({children}: {children?: React.ReactNode}) => {
        scrollProviderMounts += 1
        if (options?.throwInScrollProvider) {
          throw new Error('intentional scroll-provider failure')
        }
        return <View testID="scroll-provider">{children}</View>
      },
      useScrollHandlers: () => ({}),
      ErrorBoundary: TestErrorBoundary,
    }
  }

  it('engages kill switch when bridge chrome throws, then paints plain children only', async () => {
    const host = createHost({throwInScrollProvider: true})
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})

    const view = render(
      <BokehFeedBridge getTarget={() => undefined} host={host}>
        {() => <Text testID="plain-row">plain-row</Text>}
      </BokehFeedBridge>,
    )

    await waitFor(() => {
      expect(isBokehRuntimeKilled()).toBe(true)
    })

    expect(screen.getByTestId('plain-row')).toBeTruthy()

    // Remount after latch: must skip ScrollProvider / motion wiring entirely.
    scrollProviderMounts = 0
    const safeHost = createHost({throwInScrollProvider: false})
    view.rerender(
      <BokehFeedBridge getTarget={() => undefined} host={safeHost}>
        {() => <Text testID="plain-row">plain-row</Text>}
      </BokehFeedBridge>,
    )

    await act(async () => {
      await Promise.resolve()
    })

    expect(isBokehRuntimeKilled()).toBe(true)
    expect(scrollProviderMounts).toBe(0)
    expect(screen.getByTestId('plain-row')).toBeTruthy()
    expect(screen.queryByTestId('scroll-provider')).toBeNull()

    spy.mockRestore()
  })

  it('stays degraded across subsequent cycles (no re-wrapping after kill)', async () => {
    killBokehRuntime('pre-latched-for-cycle-test')
    expect(isBokehRuntimeKilled()).toBe(true)

    const host = createHost()
    scrollProviderMounts = 0
    let visibilityCalls = 0

    render(
      <BokehFeedBridge getTarget={() => undefined} host={host}>
        {({onItemVisibilityChange}) => {
          // Bypass path omits the handler so host List can skip viewability.
          expect(onItemVisibilityChange).toBeUndefined()
          visibilityCalls += 1
          return <Text testID="cycle-plain">ok</Text>
        }}
      </BokehFeedBridge>,
    )

    expect(screen.getByTestId('cycle-plain')).toBeTruthy()
    expect(scrollProviderMounts).toBe(0)
    expect(visibilityCalls).toBe(1)
    expect(screen.queryByTestId('scroll-provider')).toBeNull()
  })

  it('Fallback effect path latches the kill switch after a chrome exception', async () => {
    const host = createHost({throwInScrollProvider: true})
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})

    render(
      <BokehFeedBridge getTarget={() => undefined} host={host}>
        {() => <Text testID="effect-plain">effect-plain</Text>}
      </BokehFeedBridge>,
    )

    await waitFor(() => {
      expect(isBokehRuntimeKilled()).toBe(true)
    })
    expect(screen.getByTestId('effect-plain')).toBeTruthy()

    spy.mockRestore()
  })
})
