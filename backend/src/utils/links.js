function parseHttps(value) {
  if (typeof value !== 'string' || value.length > 500) return null
  let url
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  // "https://revolut.me@evil.example" opens evil.example: no user names, passwords or ports
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  return url
}

// The address if it is a personal Revolut payment page (https://revolut.me/name), else null
export function revolutLink(value) {
  const url = parseHttps(value)
  return url?.hostname === 'revolut.me' && url.pathname !== '/' ? url.href : null
}

export function isHttpsLink(value) {
  return parseHttps(value) !== null
}
