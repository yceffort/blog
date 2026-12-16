'use client'

import {TweaksSwitchRow} from '@yceffort/shared/components'
import {usePushSubscription} from '@yceffort/shared/hooks'
import {startTransition, useOptimistic} from 'react'

// 공통 Tweaks 패널 뒤에 붙는 blog 고유 항목
export default function BlogTweaks() {
  const {pushState, togglePush} = usePushSubscription('tweaks')
  // 구독은 푸시 서비스 등록과 서버 저장이 끝나야 'on'이 되므로, 그동안 누른 결과를 먼저 보여 주고 실패하면 되돌린다.
  const [pushOn, setPushOn] = useOptimistic(pushState === 'on')
  const onTogglePush = () => {
    // 스위치가 버튼이 아니라 처리 중에도 눌리므로, 그때 겉모습만 뒤집히지 않게 막는다.
    if (pushState === 'busy') {
      return
    }
    startTransition(async () => {
      setPushOn(!pushOn)
      await togglePush()
    })
  }
  if (pushState === 'unsupported') {
    return null
  }
  return (
    <TweaksSwitchRow
      label="new post alerts"
      on={pushOn}
      busy={pushState === 'busy'}
      onToggle={onTogglePush}
    />
  )
}
