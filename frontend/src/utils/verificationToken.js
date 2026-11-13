let token = ''

export function captureStudentVerification(location, history) {
  const url = new URL(location.href)
  if (url.pathname.replace(/\/+$/, '') !== '/verify-student-email') return
  const value = url.searchParams.get('token') || ''
  token = value.length <= 4096 ? value : ''
  url.searchParams.delete('token')
  history.replaceState(history.state, '', url.pathname + url.search + url.hash)
}

export const getStudentVerificationToken = () => token
export function clearStudentVerificationToken() { token = '' }
