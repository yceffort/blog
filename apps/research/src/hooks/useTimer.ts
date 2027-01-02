'use client'

import {useCallback, useEffect, useState} from 'react'

export function useTimer() {
  const [elapsedMs, setElapsedMs] = useState(0)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const isRunning = startedAt !== null

  useEffect(() => {
    if (startedAt === null) return undefined
    const interval = setInterval(() => {
      setElapsedMs(Date.now() - startedAt)
    }, 100)
    return () => clearInterval(interval)
  }, [startedAt])

  const toggle = () => setStartedAt(isRunning ? null : Date.now() - elapsedMs)
  const reset = useCallback(() => {
    setStartedAt(null)
    setElapsedMs(0)
  }, [])

  const minutes = Math.floor(elapsedMs / 60000)
  const seconds = Math.floor((elapsedMs % 60000) / 1000)
  const elapsedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`

  return {elapsedTime, isRunning, toggle, reset}
}
