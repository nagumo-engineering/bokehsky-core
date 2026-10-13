import {describe, expect, it} from '@jest/globals'

import {
  DEFAULT_BOKEH_UI,
  resolveBokehConfig,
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
    expect(config.feedbackStyle).toBe(DEFAULT_BOKEH_UI.feedbackStyle)
    expect(config.showActionToasts).toBe(DEFAULT_BOKEH_UI.showActionToasts)
    expect(config.quickKeepTrigger).toBe(DEFAULT_BOKEH_UI.quickKeepTrigger)
    expect(config.penalizeFastScrolling).toBe(false)
    expect(config.hasSeenBadgeCoach).toBe(false)
    expect(config.hasSeenFirstBlur).toBe(false)
    expect(config.feedbackStyle).toBe('float')
    expect(config.showActionToasts).toBe(true)
    expect(config.quickKeepTrigger).toBe('badge_longpress')
  })

  it('falls back when stored values are null / undefined / invalid', () => {
    const config = resolveBokehConfig({
      preset: 'distill',
      enabled: 'yes' as never,
      feedbackStyle: undefined,
      showActionToasts: 'yes' as never,
      quickKeepTrigger: 'not-a-trigger' as never,
      penalizeFastScrolling: 'yes' as never,
      hasSeenBadgeCoach: null as never,
      hasSeenFirstBlur: 'yes' as never,
    })

    expect(config.preset).toBe('distill')
    expect(config.enabled).toBe(true)
    expect(config.feedbackStyle).toBe('float')
    expect(config.showActionToasts).toBe(true)
    expect(config.quickKeepTrigger).toBe('badge_longpress')
    expect(config.penalizeFastScrolling).toBe(false)
    expect(config.hasSeenBadgeCoach).toBe(false)
    expect(config.hasSeenFirstBlur).toBe(false)
  })

  it('preserves valid upgraded prefs from storage', () => {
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
    expect(config.feedbackStyle).toBe('haptics')
    expect(config.showActionToasts).toBe(false)
    expect(config.quickKeepTrigger).toBe('action_button')
    expect(config.penalizeFastScrolling).toBe(true)
    expect(config.hasSeenBadgeCoach).toBe(true)
    expect(config.hasSeenFirstBlur).toBe(true)
  })

  it('uses full defaults for null / empty storage', () => {
    expect(resolveBokehConfig(null)).toMatchObject(DEFAULT_BOKEH_UI)
    expect(resolveBokehConfig(undefined)).toMatchObject(DEFAULT_BOKEH_UI)
  })
})
