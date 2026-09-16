import {describe, expect, it} from '@jest/globals'
import {canPruneSanctuary} from '@bokehsky/core'

describe('canPruneSanctuary', () => {
  it('allows prune only when both graphs are complete', () => {
    expect(canPruneSanctuary(true, true)).toBe(true)
  })

  it('blocks prune when follows are incomplete', () => {
    expect(canPruneSanctuary(false, true)).toBe(false)
  })

  it('blocks prune when followers are incomplete', () => {
    expect(canPruneSanctuary(true, false)).toBe(false)
  })

  it('blocks prune when both sides are incomplete', () => {
    expect(canPruneSanctuary(false, false)).toBe(false)
  })
})
