import {describe, expect, it} from '@jest/globals'

import {formatFocusDelta, formatFocusPts} from '@bokehsky/core'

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
