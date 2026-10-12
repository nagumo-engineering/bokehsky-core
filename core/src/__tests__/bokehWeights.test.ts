import {describe, expect, it} from '@jest/globals'

import {
  DEFAULT_BOKEH_WEIGHTS,
  PENALTY_WEIGHT,
  POSITIVE_WEIGHT,
  WEIGHT_VALUE_MAX,
  mergeCustomWeights,
  resolveBokehConfig,
  resolveBokehWeights,
  sanitizeCustomWeights,
  toStoredBokehConfig,
} from '@bokehsky/core'

describe('Bokeh custom weights', () => {
  it('defaults match PENALTY_WEIGHT / POSITIVE_WEIGHT', () => {
    const weights = resolveBokehWeights()
    expect(weights.penalty.flick).toBe(PENALTY_WEIGHT.flick)
    expect(weights.positive.like).toBe(POSITIVE_WEIGHT.like)
    expect(weights).toEqual(DEFAULT_BOKEH_WEIGHTS)
  })

  it('merges and clamps custom weights into resolveBokehConfig', () => {
    const config = resolveBokehConfig({
      preset: 'balanced',
      customWeights: {
        penalty: {flick: 8, quick_exit: -3 as never, manual: 999},
        positive: {like: 12.4},
      },
    })
    expect(config.weights.penalty.flick).toBe(8)
    expect(config.weights.penalty.quick_exit).toBe(
      DEFAULT_BOKEH_WEIGHTS.penalty.quick_exit,
    )
    expect(config.weights.penalty.manual).toBe(WEIGHT_VALUE_MAX)
    expect(config.weights.positive.like).toBe(12.4)
    expect(config.weights.positive.reply).toBe(POSITIVE_WEIGHT.reply)
  })

  it('persists only diffs via toStoredBokehConfig', () => {
    const config = resolveBokehConfig({
      preset: 'balanced',
      customWeights: {penalty: {flick: 7}},
    })
    const stored = toStoredBokehConfig(config)
    expect(stored.customWeights).toEqual({penalty: {flick: 7}})
  })

  it('mergeCustomWeights deep-merges then drops defaults', () => {
    const merged = mergeCustomWeights(
      {penalty: {flick: 7}},
      {positive: {like: 12}, penalty: {manual: 20}},
    )
    expect(merged).toEqual({
      penalty: {flick: 7, manual: 20},
      positive: {like: 12},
    })
    expect(sanitizeCustomWeights({penalty: {flick: PENALTY_WEIGHT.flick}})).toEqual(
      {},
    )
  })
})
