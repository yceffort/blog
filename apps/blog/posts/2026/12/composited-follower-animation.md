---
title: '<em>컴포지터</em>로 옮긴 애니메이션이 메인 스레드를 덜어 주지 못하는 조건'
tags:
  - browser
  - web-performance
  - animation
  - debugging
published: false
date: 2026-12-10 22:00:00
description: '막대를 따라가는 라벨만 컴포지터로 옮기면 합성 실패 경고는 사라지지만 스타일 재계산은 한 번도 줄지 않고, 메인 스레드가 막히는 순간 라벨이 막대를 두고 먼저 도착한다. 재현 페이지와 Chromium 156 소스로 이유를 따라간다.'
---

## Table of Contents

## 라벨이 막대보다 먼저 도착한다

아래 데모에는 파란 막대와 그 끝에 붙은 빨간 라벨이 있다. 막대의 폭이 바뀌면 막대는 새 폭까지 천천히 늘어나고, 라벨은 막대 끝에 붙은 채 함께 밀려난다. 처음 설정은 막대가 메인 스레드에서, 라벨이 컴포지터에서 움직이는 조합이다. 여기서 "바꾸고 메인 스레드 400ms 막기"를 누르면 막대는 도중에 멈춰 있는데 라벨만 혼자 목적지까지 가 버린다.

<LiveDemo src="/demos/composited-follower-animation/index.html" title="막대와 라벨을 각각 메인 스레드와 컴포지터에 두고 폭을 바꿔 볼 수 있다. 메인 스레드를 막는 버튼은 이 글 페이지 전체를 400ms 멈춘다" height={520} />

라벨이 컴포지터에서 움직이게 된 것은 성능을 위한 수정 때문이다. 원래 라벨은 [`composite: 'accumulate'`](https://developer.mozilla.org/en-US/docs/Web/API/KeyframeEffect/composite)로 겹쳐 쌓는 애니메이션이었는데, Chrome은 이런 애니메이션을 컴포지터로 넘기지 않는다. 트레이스에 합성 실패가 찍히니 `accumulate`를 빼고 기본값인 `replace`로 바꾸는 것은 꽤 자연스러운 선택이고, 바꾸고 나면 실제로 경고도 사라진다.

그런데 같은 트레이스에서 스타일 재계산 횟수를 세어 보면 하나도 줄지 않았다. 폭을 6번 바꾸는 동안 `UpdateLayoutTree`(DevTools에서 Recalculate Style로 보이는 단계)는 고치기 전에도 후에도 341회였다. 메인 스레드의 일은 그대로인데, 메인 스레드가 막히면 둘이 갈라지는 문제만 새로 생긴 셈이다. 왜 이렇게 되는지 Chromium 소스로 따라가 보고, 따라가는 애니메이션은 무엇을 기준으로 옮겨야 하는지 살펴본다.

## 라벨을 컴포지터로 옮긴 수정

Chrome의 렌더러에서 화면을 만드는 일은 두 스레드가 나눠서 한다. 메인 스레드는 JavaScript를 실행하고, 스타일을 계산하고, 레이아웃과 페인트를 한 뒤 그 결과를 컴포지터 스레드에 넘긴다. 컴포지터 스레드는 넘겨받은 레이어를 겹쳐 프레임을 만든다. 메인 스레드가 한 프레임 분량의 일을 하는 단위를 메인 프레임이라고 부르는데, 화면이 바뀔 일이 없으면 메인 프레임은 돌지 않는다.

`transform`과 `opacity`처럼 레이어를 다시 그리지 않고 옮기거나 흐리게만 하면 되는 속성의 애니메이션은 메인 스레드가 컴포지터에 넘겨 둘 수 있다. 그러면 컴포지터가 프레임마다 값을 계산해 레이어에 적용하므로, 메인 스레드가 바빠도 애니메이션은 계속 움직인다. 애니메이션을 합성 전용 속성으로 제한하라는 오래된 권고도 이 성질에서 나왔다.[^1]

다만 `transform` 애니메이션이라고 모두 넘어가지는 않는다. Chromium은 넘기기 전에 조건을 확인하고, 넘기지 못한 이유를 비트 플래그로 남긴다.[^2] 트레이스의 `Animation` 이벤트에 남는 `compositeFailed` 값이 이것이고, Lighthouse의 Avoid non-composited animations 감사도 같은 값을 보여 준다.[^3] 이 글에 나오는 것은 16(`kEffectHasNonReplaceCompositeMode`, 합성 방식이 `replace`가 아니다), 64(`kTargetHasIncompatibleAnimations`, 같은 요소에 넘길 수 없는 애니메이션이 있다), 8192(`kUnsupportedCSSProperty`, 컴포지터가 다루지 않는 속성이다) 세 가지다.

막대 끝의 라벨처럼 다른 요소를 따라가는 애니메이션은 보통 FLIP으로 만든다. First, Last, Invert, Play의 머리글자로, 처음 위치를 기억하고, 레이아웃을 바꿔 마지막 위치로 보낸 뒤, 그 차이만큼 `transform`으로 되돌려 놓고, 되돌린 값을 0으로 줄이는 애니메이션을 재생하는 방식이다.[^4] 레이아웃은 한 번만 바뀌고 움직임은 `transform`이 맡는다. 데모의 라벨은 원래 다음과 같이 막대의 폭 변화를 따라갔다.

```js
let prevWidth

new ResizeObserver(([entry]) => {
  const width = entry.borderBoxSize[0].inlineSize
  if (prevWidth === undefined) {
    prevWidth = width
    return
  }
  const d = prevWidth - width
  prevWidth = width
  if (!d) return

  label.animate([{transform: `translateX(${d}px)`}, {transform: 'none'}], {
    duration: 900,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
    composite: 'accumulate',
  })
}).observe(bar)
```

폭은 [`ResizeObserver`](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver)가 알려 주는 [`borderBoxSize`](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserverEntry/borderBoxSize)로 읽는다. 레이아웃 크기라서 막대에 걸린 `transform`의 영향을 받지 않는다. 라벨은 바뀐 폭만큼 되돌린 자리에서 출발해 제자리로 돌아오고, 막대가 보이는 폭을 같은 곡선으로 늘리면 라벨이 막대 끝에 붙어서 움직인다.

[`Element.animate()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/animate)의 `composite`는 애니메이션이 만든 값을 원래 값과 어떻게 합칠지 정한다. 기본값 `replace`는 원래 값을 대신하고, `add`와 `accumulate`는 원래 값 위에 더한다. 같은 요소에 애니메이션이 여러 개 걸려 있으면 앞 애니메이션의 결과가 다음 애니메이션의 원래 값이 되므로, `accumulate`로 만든 애니메이션들은 서로의 효과를 더하게 된다. CSS 애니메이션에서는 [`animation-composition`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/animation-composition)이 같은 역할을 한다. 이동 중에 폭이 또 바뀌어도 앞 애니메이션은 남은 거리를 계속 줄이고 새 애니메이션이 그 위에 더해지므로, 움직임이 끊기지 않는다.

대신 이 애니메이션은 사유 16에 걸려 메인 스레드에서 돈다. 컴포지터로 옮기려면 `accumulate`를 빼고, 더해 주던 일을 직접 해야 한다. 가장 간단한 방법은 이동 중이면 지금 보이는 위치를 읽어 거기서 다시 출발하게 하는 것이다.

```js
let animation

// ResizeObserver 콜백 안에서
const offset =
  animation?.playState === 'running'
    ? new DOMMatrixReadOnly(getComputedStyle(label).transform).m41
    : 0
animation?.cancel()
animation = label.animate(
  [{transform: `translateX(${offset + d}px)`}, {transform: 'none'}],
  {duration: 900, easing: 'cubic-bezier(0.2, 0, 0, 1)'},
)
```

[`getComputedStyle()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/getComputedStyle)은 재생 중인 애니메이션의 현재 값을 돌려주고, [`DOMMatrixReadOnly`](https://developer.mozilla.org/en-US/docs/Web/API/DOMMatrixReadOnly)의 `m41`이 가로 이동량이다. `cancel()`을 부르면 라벨이 원래 자리로 돌아가므로 그 전에 읽는다. 이렇게 바꾸면 라벨의 애니메이션은 실제로 컴포지터에서 돌고, 트레이스에서도 라벨의 합성 실패 기록이 사라진다.

## 재계산은 한 번도 줄지 않았다

재현 페이지에서 막대의 폭을 120px과 360px 사이로 1.1초 간격으로 6번 바꾸면서 트레이스를 찍었다.[^5] 막대는 세 가지 방식으로 움직이게 했다. [`@property`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@property)로 등록한 `--dw`를 `accumulate`로 애니메이션하고 `scaleX(calc(1 + var(--dw) / var(--w)))`로 그리는 방식과, [`requestAnimationFrame`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)마다 JavaScript가 남은 이동량을 더해 `transform`을 쓰는 방식은 메인 스레드에서 돈다. `scaleX()` 하나를 `replace`로 재생하고 이동 중이면 지금 보이는 폭에서 다시 출발하는 방식만 컴포지터에서 돈다. 라벨은 앞의 두 코드 그대로이고, 모든 애니메이션은 900ms, `cubic-bezier(0.2, 0, 0, 1)`로 맞췄다.

데모의 처음 설정인 커스텀 프로퍼티 막대에서 라벨을 고치기 전과 후로 바꿔 보면, 라벨의 `compositeFailed`는 16과 80(16과 64를 더한 값으로, 두 번째 애니메이션부터 붙는다)에서 아무것도 남지 않는 쪽으로 바뀐다. 막대는 내내 8208(8192와 16)이다. 그런데 `UpdateLayoutTree`는 341회에서 341회, 합계 시간은 64.1ms에서 63.2ms였다. 라벨 요소가 `Animation` 사유로 다시 계산된 횟수(`StyleRecalcInvalidationTracking` 이벤트)도 두 경우 모두 335회였다. 막대를 JavaScript로 움직여도 339회와 343회로 다르지 않았고, 거꾸로 막대만 컴포지터로 옮기고 라벨을 `accumulate`로 둔 경우도 341회였다.

6번의 이동은 900ms씩이라 모두 5.4초, 60Hz로 약 324프레임이다. 341회는 이동하는 동안 프레임마다 재계산이 한 번씩 돌았다는 뜻이고, 컴포지터로 옮긴 라벨도 그 프레임마다 다시 계산됐다. 이 숫자는 막대와 라벨을 둘 다 컴포지터로 옮겼을 때만 41회(라벨은 35회), 5.4ms로 줄었다. 이동 한 번에 7회 정도로, 폭을 바꾸고 애니메이션을 시작하고 끝낼 때의 재계산으로 보인다. 재현 페이지는 요소가 몇 개뿐이라 시간 합계는 작고, 여기서 볼 것은 횟수다.

## 메인 프레임은 누가 돌리는가

이유는 메인 프레임을 누가 요청하고, 메인 프레임이 돌 때 무엇을 하는지에 있다. 아래 인용은 Chromium [`156.0.8078.4`](https://github.com/chromium/chromium/tree/156.0.8078.4) 태그(커밋 `f842f52e`) 기준이다.

요청하는 쪽부터 보면, [`DocumentTimeline::ScheduleNextService()`](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/document_timeline.cc#L111-L131)는 타임라인에 걸린 애니메이션마다 다음에 값이 바뀔 때까지 남은 시간을 묻고, 가장 짧은 값이 아주 작으면 다음 프레임에 다시 서비스를 예약한다. 남은 시간을 돌려주는 [`Animation::TimeToEffectChange()`](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/animation.cc#L3376-L3401)에는 다음 분기가 있다.

```cpp
// If this animation has no effect, we can skip ticking it on main.
if (!HasActiveAnimationsOnCompositor() && !animation_has_no_effect_ &&
    (content_->GetPhase() == Timing::kPhaseActive)) {
  return AnimationTimeDelta();
}
```

컴포지터에서 돌지 않는 애니메이션이 재생 중이면 0을 돌려준다. 그런 애니메이션이 하나라도 있으면 메인 프레임이 매 프레임 예약된다는 뜻이다. 컴포지터에서 도는 애니메이션은 이 분기를 지나 효과가 다음에 바뀌는 시점, 즉 끝날 때까지의 시간을 돌려준다. 둘 다 컴포지터에 있을 때 재계산이 41회로 줄어든 것은 이 때문이다.

다음은 메인 프레임이 돌 때 하는 일이다. 메인 프레임마다 [`LocalFrameView::ServiceScrollAnimations()`](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/frame/local_frame_view.cc#L3998-L4029)가 [`DocumentAnimations::UpdateAnimationTimingForAnimationFrame()`](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/document_animations.cc#L190-L208)을 부르고, 이 함수는 문서의 모든 타임라인을 서비스한다([`UpdateAnimationTiming()`](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/document_animations.cc#L68-L75)). 타임라인 쪽의 [`AnimationTimeline::ServiceAnimations()`](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/animation_timeline.cc#L118-L149)는 갱신이 필요한 애니메이션 전부를 돌며 `Update()`를 부른다.

```cpp
for (Animation* animation : animations) {
  if (!animation->Update(reason))
    animations_needing_update_.erase(animation);
}
```

여기에는 컴포지터에서 도는 애니메이션을 건너뛰는 분기가 없다. `Update()`가 이어서 부르는 [`KeyframeEffect::ApplyEffects()`](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/keyframe_effect.cc#L698-L742)도 현재 시각의 값을 계산한 뒤, 값이 바뀌었으면 대상 요소에 애니메이션 스타일을 다시 계산하라고 표시한다.

```cpp
if (changed) {
  effect_target_->SetNeedsAnimationStyleRecalc();
}
```

결국 컴포지터 애니메이션은 스스로 메인 프레임을 요청하지 않을 뿐이다. 다른 무엇 때문에 메인 프레임이 돌면, 그 프레임에서 메인 스레드도 값을 계산하고 요소를 다시 계산한다. 막대가 메인 스레드에서 움직이는 동안에는 막대가 매 프레임 메인 프레임을 요청하므로, 라벨을 컴포지터로 옮겨도 라벨 요소는 프레임마다 다시 계산된다. 막대를 `requestAnimationFrame`으로 그린 경우도 같았던 것은, 일단 메인 프레임이 돌면 누가 요청했든 타임라인 전체가 서비스되기 때문이다. 앞의 수정 코드가 `getComputedStyle()`로 컴포지터 애니메이션의 지금 위치를 읽을 수 있는 것도 메인 스레드가 이 값을 따로 계산하고 있어서다.

## 메인 스레드가 막힌 400ms 동안

재계산이 줄지 않는 것만이라면 손해는 없다. 차이가 생기는 것은 처음 데모에서 본 것처럼 메인 스레드가 바쁠 때다. 폭을 120px에서 360px로 바꾸고 150ms 뒤 메인 스레드를 400ms 막은 다음, 프레임마다 막대 끝과 라벨 사이 간격을 쟀다. 아래 차트는 멈춰 있을 때의 간격을 0으로 두고 그 차이를 그린 것이다.

<Chart src="/charts/composited-follower-animation/jank.json" />

둘 다 메인 스레드에 있으면 막혀 있는 동안 새 프레임이 아예 나오지 않는다. 녹화된 프레임이 33개나 34개로, 컴포지터가 낀 조합의 56개나 57개보다 적은 것이 그 흔적이다. 화면 전체가 멈췄다가 메인 스레드가 풀리면 막대와 라벨이 함께 다음 위치로 넘어가고, 간격은 1px 이상 달라지지 않았다. 둘 다 컴포지터에 있으면 메인 스레드가 막혀 있어도 컴포지터가 마지막으로 넘겨받은 레이어로 프레임을 계속 만들고, 막대와 라벨이 함께 끝까지 움직인다. 이때도 간격 변화는 1px이었다.

갈라진 조합에서는 컴포지터 쪽만 움직인다. 라벨이 컴포지터에 있으면 막대는 멈춰 있는데 라벨만 목적지까지 가서 간격이 125px 벌어지고, 막대가 컴포지터에 있으면 막대만 늘어나 멈춰 있는 라벨을 124px 덮는다. 이동 거리가 240px이니 절반이 넘는 거리만큼 떨어져 있었던 셈이다. 메인 스레드가 풀리면 멈춰 있던 쪽이 한 번에 따라붙는다.

둘이 함께 멈추는 것과 한쪽만 움직이는 것 중 어느 쪽이 나은지는 화면에 따라 다를 수 있다. 다만 따라가는 요소는 대상에 붙어 있는 것이 목적이므로, 개인적으로는 함께 멈추는 쪽이 덜 어색하다고 본다. 라벨이 막대에서 떨어져 혼자 앞서가는 모습은 버벅임보다 더 눈에 띄는 고장처럼 보인다.

## 도중에 폭이 또 바뀌면

스레드를 맞춰도 남는 차이가 하나 더 있다. `accumulate`를 빼면서 넣은 "지금 위치에서 다시 출발하기"는 `accumulate`와 같은 움직임이 아니다. 남은 비율을 $R(s)$(시작하고 $s$ms가 지났을 때 아직 남은 이동의 비율)라고 하고, 0ms에 $d_1$, $\tau$ms에 $d_2$만큼 폭이 바뀌었다고 하자. `accumulate`는 두 애니메이션의 남은 이동을 그대로 더한다.

$$
x_\text{acc}(t) = d_1 R(t) + d_2 R(t - \tau)
$$

다시 출발하는 방식은 $\tau$에 남아 있던 $d_1 R(\tau)$를 새 이동량에 얹어 곡선 하나로 다시 시작한다.

$$
x_\text{restart}(t) = \bigl(d_1 R(\tau) + d_2\bigr) R(t - \tau)
$$

둘의 차이는 $d_1 \bigl(R(\tau) R(t - \tau) - R(t)\bigr)$로, 끼어든 뒤의 이동량 $d_2$와는 상관없이 앞 이동량 $d_1$에 비례한다. 이 글의 easing으로 계산하면 차이는 80ms에 끼어들었을 때 가장 커서, 그로부터 80ms 뒤에 앞 이동량의 22.0%가 된다. 150ms에 끼어들면 최대 14.2%다.

재현 페이지에서 폭을 120px에서 360px로 바꾸고 애니메이션 시간 150ms에 600px로 다시 바꿨다. 보통 속도로 재면 애니메이션이 시작되는 프레임이 조합마다 한 프레임씩 어긋나는 잡음이 섞여서, CDP [`Animation.setPlaybackRate`](https://chromedevtools.github.io/devtools-protocol/tot/Animation/#method-setPlaybackRate)로 모든 애니메이션을 10배 느리게 돌려 재고 시간은 애니메이션 시간으로 환산했다.

<Chart src="/charts/composited-follower-animation/interrupt.json" />

막대는 커스텀 프로퍼티(`accumulate`)로, 라벨은 컴포지터(다시 출발)로 움직인 조합에서 라벨이 최대 34px 뒤처졌다. 앞 이동량 240px의 14.2%인 계산값 34.0px과 같고, 차트의 실측 선도 계산 선을 따라간다. 막대가 다시 출발하고 라벨이 `accumulate`인 반대 조합에서는 같은 크기로 반대 방향인 34px에서 36px가 나왔다. 둘이 같은 방식이면 둘 다 메인 스레드(1px)이든 둘 다 컴포지터(2px)이든 함께 움직였다. 다시 출발하는 방식이 `accumulate`와 다른 곡선을 그려도, 막대와 라벨이 같은 곡선을 그리면 서로는 어긋나지 않는다.

`accumulate`가 그리는 곡선을 `replace` 애니메이션 하나로 똑같이 재현하려면, 남아 있는 이동들의 곡선을 모두 더해 키프레임으로 만들어야 한다. 이 방법을 라이브러리에 구현해 본 과정은 [number-flow 성능 개선기](/2026/10/number-flow-compositor-performance)에 적었다.

## 옮길 것은 라벨이 아니라 막대였다

처음 데모에서 막대를 "컴포지터 (transform)"로 바꾸고 같은 버튼을 눌러 보면, 이번에는 메인 스레드가 막혀 있는 동안에도 막대와 라벨이 붙은 채로 끝까지 간다. 측정에서도 재계산이 341회에서 41회로 줄면서, 메인 스레드를 막아도, 도중에 폭이 또 바뀌어도 간격이 2px 넘게 달라지지 않은 것은 이 조합뿐이었다. 둘 다 메인 스레드에 둔 조합도 함께 움직이기는 했지만 재계산은 341회 그대로였다. 따라가는 애니메이션에서 메인 스레드를 덜어 주는 수정은 따라가는 쪽이 아니라 따라가는 대상에서 시작해야 한다.

대상을 옮길 수 없는 경우도 흔하다. JavaScript가 프레임마다 숫자를 바꾸는 카운트업, `width`처럼 레이아웃 속성을 움직이는 애니메이션, 등록된 커스텀 프로퍼티(사유 8192)나 `accumulate`(사유 16)로 움직이는 애니메이션은 메인 스레드에 남는다. 이때 따라가는 쪽만 컴포지터로 옮기면 재계산은 그대로이고 동기만 잃는다. 따라가는 쪽도 메인 스레드에 두고 대상과 같은 방식으로 겹치는 편이 낫고, 이 경우 `accumulate`는 고칠 대상이 아니라 라벨을 막대와 같은 곡선 위에 붙들어 두는 장치다. 대상을 JavaScript가 그리고 있다면 따라가는 쪽도 같은 루프에서 같은 값으로 그리는 방법도 있다.

대상이 어느 스레드에서 움직이는지는 라이브러리 안에 숨어 있는 경우가 많아서 코드보다 트레이스로 보는 편이 확실하다. 이동하는 동안 프레임마다 Recalculate Style이 찍히면 메인 프레임이 돌고 있는 것이고, 그 안에서 컴포지터로 옮긴 애니메이션은 메인 스레드의 일을 줄여 주지 못한다. `compositeFailed`가 비었다는 것은 그 애니메이션 하나가 컴포지터로 넘어갔다는 뜻일 뿐이다. CPU 감속을 걸거나 일부러 긴 태스크를 끼워 넣고 둘이 붙어 있는지 보면, 갈라진 조합은 데모에서처럼 금방 드러난다.

[^1]: [Stick to compositor-only properties and manage layer count](https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count) (web.dev, 2015). `transform`과 `opacity` 위주로 애니메이션하라는 권고와 그 이유를 설명한다.

[^2]: Chromium `156.0.8078.4`의 [`compositor_animations.h`](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L70-L134)에 사유 목록이 있다. 16은 [87행](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L87), 64는 [93행](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L93), 8192는 [105행](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L105)이다.

[^3]: [Avoid non-composited animations](https://developer.chrome.com/docs/lighthouse/performance/non-composited-animations) (Chrome for Developers). 합성되지 않은 애니메이션과 그 사유를 보여 주는 감사다.

[^4]: [FLIP Your Animations](https://aerotwist.com/blog/flip-your-animations/) (Paul Lewis, 2015). FLIP이라는 이름과 방식을 처음 정리한 글이다.

[^5]: 측정은 Apple Silicon macOS에서 Playwright 1.64.1의 headless Chromium 156.0.8078.4로 했다. 조합마다 3번 재서 중앙값을 썼고, 두 번째 반복은 조합 순서를 뒤집었다. 트레이스 카테고리는 `devtools.timeline`, `blink.animations`, `disabled-by-default-devtools.timeline.invalidationTracking`이고, 막대와 라벨의 간격은 CDP [`Page.startScreencast`](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast)로 받은 프레임의 픽셀로 쟀다. 재현 페이지와 측정 스크립트(`measure.mjs`), 끼어들기 계산(`model.mjs`)은 [blog-experiments의 composited-follower-animation](https://github.com/yceffort/blog-experiments/tree/main/composited-follower-animation)에 있다.
