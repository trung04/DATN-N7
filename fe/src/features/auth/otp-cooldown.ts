import { useEffect, useState } from 'react'

const OTP_RESEND_COOLDOWN_SECONDS = 60

function cooldownKey(email: string, purpose: 'verification' | 'password-reset') {
  return `auth:otp-resend:${purpose}:${email.trim().toLowerCase()}`
}

export function startOtpResendCooldown(email: string, purpose: 'verification' | 'password-reset') {
  if (!email) return
  const key = cooldownKey(email, purpose)
  sessionStorage.setItem(key, String(Date.now() + OTP_RESEND_COOLDOWN_SECONDS * 1000))
  window.dispatchEvent(new CustomEvent('auth-otp-cooldown-updated', { detail: key }))
}

export function clearOtpResendCooldown(email: string, purpose: 'verification' | 'password-reset') {
  if (!email) return
  sessionStorage.removeItem(cooldownKey(email, purpose))
}

function readOrInitDeadline(key: string): number {
  const storedDeadline = sessionStorage.getItem(key)
  if (storedDeadline) return Number(storedDeadline) || 0
  const deadline = Date.now() + OTP_RESEND_COOLDOWN_SECONDS * 1000
  sessionStorage.setItem(key, String(deadline))
  return deadline
}

function computeSecondsLeft(deadline: number): number {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
}

export function useOtpResendCooldown(
  email: string,
  purpose: 'verification' | 'password-reset',
  enabled = true,
) {
  const key = email && enabled ? cooldownKey(email, purpose) : ''
  const [state, setState] = useState<{ key: string; seconds: number }>(() => {
    if (!key) return { key: '', seconds: 0 }
    return { key, seconds: computeSecondsLeft(readOrInitDeadline(key)) }
  })

  useEffect(() => {
    if (!key) return

    let deadline = readOrInitDeadline(key)

    const update = () => {
      const remaining = computeSecondsLeft(deadline)
      setState({ key, seconds: remaining })
      if (remaining === 0) sessionStorage.removeItem(key)
    }

    const handleCooldownUpdated = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== key) return
      deadline = Number(sessionStorage.getItem(key)) || 0
      update()
    }

    const initialTick = window.setTimeout(update, 0)
    const interval = window.setInterval(update, 1000)
    window.addEventListener('auth-otp-cooldown-updated', handleCooldownUpdated)
    return () => {
      window.clearTimeout(initialTick)
      window.clearInterval(interval)
      window.removeEventListener('auth-otp-cooldown-updated', handleCooldownUpdated)
    }
  }, [key])

  if (!key) return 0
  return state.key === key ? state.seconds : computeSecondsLeft(readOrInitDeadline(key))
}

export function formatOtpCountdown(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, '0')
  const remainder = (seconds % 60).toString().padStart(2, '0')
  return `${minutes}:${remainder}`
}
