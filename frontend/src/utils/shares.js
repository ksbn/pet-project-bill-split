// Who pays what part of an expense, from the saved shares. Null when the shares are unknown.
export function describeShares(expense, users) {
  const shares = (expense.splits ?? [])
    .map((s) => ({ name: users.find((u) => u.id === s.user_id)?.name ?? "unknown", cents: Math.round(Number(s.amount) * 100) }))
  if (shares.length === 0) return null

  const amounts = shares.map((s) => s.cents)
  const lowest = Math.min(...amounts)
  const difference = Math.max(...amounts) - lowest
  const euros = (cents) => `€${(cents / 100).toFixed(2)}`

  if (difference === 0) return `${euros(lowest)} per person`
  // An even split can leave a few cents that one person carries
  if (lowest > 0 && difference < shares.length) return `about ${euros(lowest)} per person`
  return shares.filter((s) => s.cents > 0).map((s) => `${s.name} ${euros(s.cents)}`).join(", ")
}
