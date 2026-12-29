import { describe, it, expect } from 'vitest'
import { describeShares } from '../utils/shares'

const users = [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }, { id: 3, name: 'Carla' }]
const text = (...amounts) => describeShares({ splits: amounts.map((amount, i) => ({ user_id: i + 1, amount })) }, users)

describe('describeShares', () => {
  it.each([
    ['an even split', ['30.00', '30.00', '30.00'], '€30.00 per person'],
    ['an even split with a cent left over', ['33.34', '33.33', '33.33'], 'about €33.33 per person'],
    ['a custom split', ['50.00', '40.00', '10.00'], 'Alice €50.00, Bob €40.00, Carla €10.00'],
    ['a custom split that leaves someone out', ['50.00', '0.00', '40.00'], 'Alice €50.00, Carla €40.00'],
    ['one cent for one person', ['0.01', '0.00', '0.00'], 'Alice €0.01'],
  ])('describes %s', (_label, amounts, expected) => expect(text(...amounts)).toBe(expected))

  it('keeps the shares of an old expense when someone joins later', () => {
    expect(text('45.00', '45.00')).toBe('€45.00 per person') // three members now
  })

  it('says nothing when the shares are unknown', () => {
    expect(describeShares({}, users)).toBeNull()
    expect(text()).toBeNull()
  })
})
