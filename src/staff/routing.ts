const configuredBase = import.meta.env.BASE_URL
export const APP_BASE_PATH = configuredBase.startsWith('/') ? configuredBase : '/'

export function appPath(path: string) {
  return `${APP_BASE_PATH}${path.replace(/^\/+/, '')}`
}

export function currentAppPath() {
  const pathname = window.location.pathname
  if (APP_BASE_PATH !== '/' && pathname.startsWith(APP_BASE_PATH)) {
    return `/${pathname.slice(APP_BASE_PATH.length)}`
  }
  return pathname || '/'
}

export function restoreGithubPagesRoute() {
  const search = new URLSearchParams(window.location.search)
  const route = search.get('route')
  if (!route) return
  search.delete('route')
  const queryString = search.toString()
  const query = queryString ? `?${queryString}` : ''
  window.history.replaceState(null, '', `${appPath(route)}${query}${window.location.hash}`)
}
