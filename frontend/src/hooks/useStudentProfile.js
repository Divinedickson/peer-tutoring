import { useEffect, useState } from 'react'
import { studentApi } from '../services/studentApi.js'
import { verifiedStudentMembership } from '../utils/studentAccount.js'

export default function useStudentProfile(user) {
  const [state, setState] = useState({ userId: null, phase: 'anonymous', verified: false, schoolName: '', year: '' })
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    const userId = user.id
    Promise.all([studentApi.membership(controller.signal), studentApi.schools(controller.signal)]).then(([membership, schools]) => {
      if (!controller.signal.aborted) { const profile = verifiedStudentMembership(membership, schools); setState({ ...profile, user, userId, phase: profile.verified ? 'verified' : 'pending' }) }
    }).catch((error) => {
      if (!controller.signal.aborted) setState({ user, userId, phase: error.code === 'missing' ? 'missing' : 'unavailable', verified: false, schoolName: '', year: '' })
    })
    return () => controller.abort()
  }, [user, revision])
  const current = !user ? { phase: 'anonymous', verified: false, schoolName: '', year: '' }
    : state.user === user ? state : { phase: 'loading', verified: false, schoolName: '', year: '' }
  return { ...current, refresh: () => { setState({ user, userId: user?.id, phase: 'loading', verified: false, schoolName: '', year: '' }); setRevision((value) => value + 1) } }
}
