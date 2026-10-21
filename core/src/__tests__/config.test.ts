import {describe, expect, it} from '@jest/globals'

import {
  DEFAULT_BOKEH_FEEDBACK,
  DEFAULT_BOKEH_UI,
  feedbackPrefsFromLegacyStyle,
  resolveBokehConfig,
  toStoredBokehConfig,
  type BokehConfigStored,
} from '@bokehsky/core'

describe('resolveBokehConfig UI prefs (storage upgrade)', () => {
  it('falls back to defaults when new flags are missing from old storage', () => {
    const legacy: BokehConfigStored = {
      preset: 'balanced',
      showFocusIndicator: true,
    }

    const config = resolveBokehConfig(legacy)

    expect(config.enabled).toBe(true)
    expect(config.showScrollFeedback).toBe(
      DEFAULT_BOKEH_UI.showScrollFeedback,
    )
    expect(config.enableScrollHaptics).toBe(
      DEFAULT_BOKEH_UI.enableScrollHaptics,
    )
    expect(config.feedbackThrottleMs).toBe(
      DEFAULT_BOKEH_UI.feedbackThrottleMs,
    )
    expect(config.showLiveStatusIndicator).toBe(
      DEFAULT_BOKEH_UI.showLiveStatusIndicator,
    )
    expect(config.showActionToasts).toBe(DEFAULT_BOKEH_UI.showActionToasts)
    expect(config.quickKeepTrigger).toBe(DEFAULT_BOKEH_UI.quickKeepTrigger)
    expect(config.penalizeFastScrolling).toBe(false)
    expect(config.hasSeenBadgeCoach).toBe(false)
    expect(config.hasSeenFirstBlur).toBe(false)
    expect(config.showActionToasts).toBe(true)
    expect(config.quickKeepTrigger).toBe('badge_longpress')
  })

  it('falls back when stored values are null / undefined / invalid', () => {
    const config = resolveBokehConfig({
      preset: 'distill',
      enabled: 'yes' as never,
      feedbackStyle: undefined,
      feedbackThrottleMs: 50 as never,
      showActionToasts: 'yes' as never,
      quickKeepTrigger: 'not-a-trigger' as never,
      penalizeFastScrolling: 'yes' as never,
      hasSeenBadgeCoach: null as never,
      hasSeenFirstBlur: 'yes' as never,
    })

    expect(config.preset).toBe('distill')
    expect(config.enabled).toBe(true)
    expect(config.showScrollFeedback).toBe(true)
    expect(config.enableScrollHaptics).toBe(true)
    expect(config.feedbackThrottleMs).toBe(100)
    expect(config.showLiveStatusIndicator).toBe(false)
    expect(config.showActionToasts).toBe(true)
    expect(config.quickKeepTrigger).toBe('badge_longpress')
    expect(config.penalizeFastScrolling).toBe(false)
    expect(config.hasSeenBadgeCoach).toBe(false)
    expect(config.hasSeenFirstBlur).toBe(false)
  })

  it('migrates legacy feedbackStyle into orthogonal scroll prefs', () => {
    const config = resolveBokehConfig({
      preset: 'balanced',
      enabled: false,
      feedbackStyle: 'haptics',
      showActionToasts: false,
      quickKeepTrigger: 'action_button',
      penalizeFastScrolling: true,
      hasSeenBadgeCoach: true,
      hasSeenFirstBlur: true,
    })

    expect(config.enabled).toBe(false)
    expect(config.showScrollFeedback).toBe(false)
    expect(config.enableScrollHaptics).toBe(true)
    expect(config.feedbackThrottleMs).toBe(100)
    expect(config.showLiveStatusIndicator).toBe(false)
    expect(config.showActionToasts).toBe(false)
    expect(config.quickKeepTrigger).toBe('action_button')
    expect(config.penalizeFastScrolling).toBe(true)
    expect(config.hasSeenBadgeCoach).toBe(true)
    expect(config.hasSeenFirstBlur).toBe(true)
  })

  it('prefers explicit scroll prefs over legacy feedbackStyle', () => {
    const config = resolveBokehConfig({
      preset: 'balanced',
      feedbackStyle: 'off',
      showScrollFeedback: true,
      enableScrollHaptics: false,
      feedbackThrottleMs: 0,
      showLiveStatusIndicator: true,
    })
    expect(config.showScrollFeedback).toBe(true)
    expect(config.enableScrollHaptics).toBe(false)
    expect(config.feedbackThrottleMs).toBe(0)
    expect(config.showLiveStatusIndicator).toBe(true)
  })

  it('round-trips non-default feedbackThrottleMs through storage', () => {
    const stored = toStoredBokehConfig(
      resolveBokehConfig({
        preset: 'balanced',
        feedbackThrottleMs: 250,
      }),
    )
    expect(stored.feedbackThrottleMs).toBe(250)
    expect(resolveBokehConfig(stored).feedbackThrottleMs).toBe(250)
  })

  it('round-trips showLiveStatusIndicator through storage', () => {
    const stored = toStoredBokehConfig(
      resolveBokehConfig({
        preset: 'balanced',
        showLiveStatusIndicator: true,
      }),
    )
    expect(stored.showLiveStatusIndicator).toBe(true)
    expect(resolveBokehConfig(stored).showLiveStatusIndicator).toBe(true)
  })

  it('maps abolished pulse style to haptics-only', () => {
    expect(feedbackPrefsFromLegacyStyle('pulse')).toEqual({
      showScrollFeedback: false,
      enableScrollHaptics: true,
      feedbackThrottleMs: 100,
      showLiveStatusIndicator: false,
    })
    expect(feedbackPrefsFromLegacyStyle('float')).toEqual(
      DEFAULT_BOKEH_FEEDBACK,
    )
  })

  it('uses full defaults for null / empty storage', () => {
    expect(resolveBokehConfig(null)).toMatchObject(DEFAULT_BOKEH_UI)
    expect(resolveBokehConfig(undefined)).toMatchObject(DEFAULT_BOKEH_UI)
  })
})
