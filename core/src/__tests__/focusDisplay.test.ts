import {describe, expect, it} from '@jest/globals'

import {
  formatFeedbackChipLabel,
  formatFocusDelta,
  formatFocusPts,
} from '@bokehsky/core'

describe('formatFocusPts / formatFocusDelta', () => {
  it('maps non-negative penalty to focus-degree display', () => {
    expect(formatFocusPts(0)).toBe('0 pts')
    expect(formatFocusPts(0.04)).toBe('0 pts')
    expect(formatFocusPts(3)).toBe('−3 pts')
    expect(formatFocusPts(15.5)).toBe('−15.5 pts')
  })

  it('inverts activity deltas for focus-degree reading', () => {
    expect(formatFocusDelta(5)).toEqual({text: '−5', isDefocus: true})
    expect(formatFocusDelta(-10)).toEqual({text: '+10', isDefocus: false})
    expect(formatFocusDelta(0)).toEqual({text: '0', isDefocus: false})
  })
})

describe('formatFeedbackChipLabel', () => {
  it('renders score + action for ledger commits', () => {
    expect(
      formatFeedbackChipLabel({sign: -1, delta: 5, action: 'flick'}),
    ).toBe('−5 · Flick')
    expect(
      formatFeedbackChipLabel({sign: -1, delta: 5, action: 'fast_skip'}),
    ).toBe('⚡ Fast Skip −5')
    expect(
      formatFeedbackChipLabel({sign: -1, delta: 15, action: 'quick_exit'}),
    ).toBe('−15 · Quick exit')
  })

  it('prefers localized actionLabel from the host', () => {
    expect(
      formatFeedbackChipLabel({
        sign: -1,
        delta: 5,
        action: 'flick',
        actionLabel: 'フリック',
      }),
    ).toBe('−5 · フリック')
    expect(
      formatFeedbackChipLabel({
        sign: -1,
        delta: 5,
        action: 'fast_skip',
        actionLabel: '高速スキップ',
      }),
    ).toBe('⚡ 高速スキップ −5')
  })

  it('falls back to bare sign without delta/action', () => {
    expect(formatFeedbackChipLabel({sign: -1})).toBe('−')
    expect(formatFeedbackChipLabel({sign: 1})).toBe('+')
    expect(formatFeedbackChipLabel({sign: 1, kind: 'keep'})).toBe('')
  })
})
