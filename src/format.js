/** Compact number formatting for quota text. */
export function formatTokens(value) {
  const count = Number(value)
  if (!Number.isFinite(count)) return '--'
  if (Math.abs(count) >= 1e8) {
    const hundredMillions = count / 1e8
    return `${hundredMillions > 9999 ? '9999+' : Math.round(hundredMillions * 10) / 10}亿`
  }
  if (Math.abs(count) >= 1e4) return `${Math.round(Math.min(count / 1e4, 9999.9) * 10) / 10}万`
  return String(Math.round(count))
}
