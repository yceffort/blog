---
title: '막대를 따라가는 라벨만 <em>컴포지터</em>로 옮기면 왜 스타일 재계산이 줄지 않는가'
tags:
  - browser
  - web-performance
  - animation
  - debugging
published: true
date: 2026-12-12 18:03:00
description: '다른 요소를 따라 움직이는 애니메이션만 컴포지터로 옮기면 스타일 재계산은 줄지 않고, 메인 스레드가 바쁠 때 따라가던 요소와 어긋난다. 그 이유와 무엇부터 옮겨야 하는지 정리했다.'
art:
  undraw: walking-together
---

아래 데모에는 파란 막대와 그 끝에 붙은 빨간 라벨이 있다. 막대의 폭이 바뀌면 막대는 새 폭까지 천천히 늘어나고, 라벨은 막대 끝에 붙은 채 함께 움직인다. 초기 설정에서는 막대가 메인 스레드에서, 라벨이 컴포지터에서 움직인다. 이 상태로 "바꾸고 메인 스레드 400ms 막기"를 누르면 막대는 도중에 멈추지만 라벨만 목적지 근처까지 이동한다.

<LiveDemo src="/demos/composited-follower-animation/index.html" title="막대와 라벨을 각각 메인 스레드와 컴포지터에 두고 폭을 바꿔 볼 수 있다. 메인 스레드를 막는 버튼은 이 글 페이지 전체를 400ms 멈춘다" height={686} />

라벨이 컴포지터에서 움직이는 것은 성능을 개선하려고 코드를 수정했기 때문이다. 원래 라벨에는 [`composite: 'accumulate'`](https://developer.mozilla.org/en-US/docs/Web/API/KeyframeEffect/composite)로 효과를 더하는 애니메이션을 사용했는데, Chrome은 이런 애니메이션을 컴포지터로 넘기지 않는다. 트레이스에 합성 실패가 기록되므로 `accumulate`를 빼고 기본값인 `replace`로 바꾸는 것은 자연스러운 선택이다. 바꾸고 나면 실제로 경고도 사라진다.

그런데 같은 트레이스에서 스타일 재계산 횟수를 확인하니 전혀 줄지 않았다. 폭을 6번 바꾸는 동안 `UpdateLayoutTree`(DevTools에서 Recalculate Style로 표시되는 단계)는 수정 전후 모두 341회였다. 메인 스레드의 스타일 재계산은 그대로인데, 메인 스레드가 막히면 막대와 라벨이 어긋나는 문제만 새로 생겼다. 이 글에서는 Chromium 소스에서 그 이유를 확인하고, 다른 요소를 따라가는 애니메이션을 컴포지터로 옮길 때 무엇을 기준으로 판단해야 하는지 살펴본다.

> 소스 인용은 Chromium `156.0.8078.4` 태그(커밋 [`f842f52e`](https://github.com/chromium/chromium/tree/f842f52ef39fd97b449eb27cff414bf05a98ddce))를 기준으로 했다. 측정은 2026년 12월 12일 Apple Silicon macOS에서 Playwright 1.64.1이 설치한 Chromium 156.0.8078.4를 헤드리스로 실행해 진행했다.
>
> 재현 페이지와 측정 스크립트(`measure.mjs`), 끼어들기 계산(`model.mjs`), 측정값은 [blog-experiments `fdc7074` composited-follower-animation](https://github.com/yceffort/blog-experiments/tree/fdc70746cd783e1df2f81c00471fd8df1c39e05c/composited-follower-animation)에 있다. 조합마다 3번 측정해 중앙값을 사용했고, 두 번째 반복에서는 조합 순서를 뒤집었다. 트레이스 카테고리는 `devtools.timeline`, `blink.animations`, `disabled-by-default-devtools.timeline.invalidationTracking`이다.
>
> 막대와 라벨 사이 간격은 CDP [`Page.startScreencast`](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast)로 받은 프레임에서 막대의 오른쪽 끝과 라벨의 왼쪽 끝 사이 픽셀 수로 구했다. 측정 페이지의 라벨은 막대 위쪽에만 걸쳐 있어서, 둘이 겹쳐도 아래쪽 줄에서 막대 끝을 확인할 수 있다.
>
> 메인 스레드의 작업 가운데 측정한 것은 스타일 재계산(`UpdateLayoutTree`)뿐이다. 페인트와 커밋 같은 다른 단계는 비교하지 않았다.

## Table of Contents

## 이 글에 나오는 용어

본문에서 반복해서 쓰는 용어를 먼저 짧게 정리한다. 메인 스레드와 컴포지터의 역할은 [탭 인디케이터 글](/2026/11/tab-indicator-transform-transition)에서 더 자세히 다뤘다.

| 용어                         | 뜻                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 메인 스레드                  | 렌더러에서 JavaScript 실행, 스타일 계산, 레이아웃, 페인트를 맡는 스레드. 긴 작업이 실행되는 동안에는 다른 일을 하지 못한다                              |
| 컴포지터                     | 메인 스레드가 넘겨준 레이어를 겹쳐 화면 프레임을 만드는 별도 스레드. 컴포지터 스레드, 합성 스레드라고도 부르고, 메인 스레드가 막혀도 프레임을 만든다    |
| 메인 프레임                  | 메인 스레드가 화면의 한 프레임을 위해 하는 작업 묶음. 애니메이션 값 갱신, 스타일 재계산, 레이아웃, 페인트가 들어 있고, 바뀔 것이 없으면 실행되지 않는다 |
| 스타일 재계산                | 요소에 적용할 CSS 값을 다시 계산하는 단계. DevTools 성능 패널에는 Recalculate Style, 트레이스에는 `UpdateLayoutTree`로 기록된다                         |
| 무효화                       | 어떤 요소의 스타일을 다음 재계산 때 다시 계산해야 한다고 표시하는 것                                                                                    |
| 컴포지터 애니메이션          | 메인 스레드가 컴포지터에 넘겨, 컴포지터가 프레임마다 값을 계산하는 애니메이션. `transform`, `opacity` 같은 일부 속성만 넘길 수 있다                     |
| 합성 실패(`compositeFailed`) | Chrome이 애니메이션을 컴포지터로 넘기지 못했을 때 트레이스에 남기는 사유 값                                                                             |
| `composite`                  | Web Animations API에서 애니메이션 값을 원래 값과 합치는 방식. 기본값 `replace`는 원래 값을 대신하고, `accumulate`는 원래 값에 더한다                    |
| FLIP                         | 레이아웃을 한 번에 바꾼 뒤, 바뀐 만큼 `transform`으로 되돌렸다가 0으로 줄여 가며 움직이는 기법                                                          |
| 따라가는 애니메이션          | 다른 요소(대상)의 크기나 위치 변화를 보고 함께 움직이는 애니메이션. 이 글에서는 막대가 대상이고 라벨이 따라간다                                         |
| 끼어들기                     | 애니메이션이 끝나기 전에 새 변화가 들어와, 남은 움직임과 새 움직임을 이어 붙여야 하는 상황                                                              |

## 라벨을 컴포지터로 옮긴 수정

`transform`과 `opacity`처럼 레이어를 다시 그리지 않고 위치나 투명도만 바꾸면 되는 속성의 애니메이션은 메인 스레드가 컴포지터에 넘길 수 있다. 그러면 컴포지터가 프레임마다 값을 계산해 레이어에 적용하므로, 메인 스레드가 바빠도 애니메이션은 계속 움직인다. 애니메이션을 합성 전용 속성으로 제한하라는 오래된 권고도 이 성질에 근거한다.[^1]

다만 `transform` 애니메이션을 모두 컴포지터로 넘길 수 있는 것은 아니다. Chromium은 넘기기 전에 조건을 확인하고, 넘기지 못한 이유를 비트 플래그로 남긴다.[^2] 이 값은 트레이스의 `Animation` 이벤트에 `compositeFailed`로 기록되며, Lighthouse의 Avoid non-composited animations 감사에서도 확인할 수 있다.[^3] 이 글에서 다루는 사유는 16(`kEffectHasNonReplaceCompositeMode`, 합성 방식이 `replace`가 아니다), 64(`kTargetHasIncompatibleAnimations`, 같은 요소에서 같은 속성을 움직이는 다른 애니메이션이 있다), 8192(`kUnsupportedCSSProperty`, 컴포지터가 다루지 않는 속성이다) 세 가지다.

막대 끝의 라벨처럼 다른 요소를 따라가는 애니메이션은 보통 FLIP으로 만든다. FLIP은 First, Last, Invert, Play의 머리글자다. 처음 위치를 저장하고, 레이아웃을 바꿔 마지막 위치로 옮긴 뒤, 그 차이만큼 `transform`으로 되돌려 놓고 되돌린 값을 0으로 줄이는 애니메이션을 재생한다.[^4] 레이아웃은 한 번만 바꾸고, 움직임은 `transform`으로 처리한다. 데모의 라벨은 원래 다음 코드로 막대의 폭 변화를 따라갔다.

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

폭은 [`ResizeObserver`](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver)에서 전달받은 [`borderBoxSize`](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserverEntry/borderBoxSize)로 읽는다. 이 값은 레이아웃 크기이므로 막대에 적용한 `transform`의 영향을 받지 않는다. 라벨은 바뀐 폭만큼 되돌린 위치에서 출발해 원래 위치로 돌아온다. 막대의 보이는 폭도 같은 곡선으로 늘리면 라벨이 막대 끝에 붙어서 움직인다.

[`Element.animate()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/animate)의 `composite`는 애니메이션으로 계산한 값을 원래 값과 어떻게 합칠지 정하는 옵션이다. 기본값 `replace`는 원래 값을 대체하고, `add`와 `accumulate`는 원래 값에 더한다. 이 글의 라벨처럼 `translateX()`로 이동만 할 때는 둘의 결과가 같지만, `scale()` 같은 값에서는 합치는 방식이 다르다. 같은 요소에 애니메이션을 여러 개 적용하면 앞 애니메이션의 결과가 다음 애니메이션의 원래 값이 되므로, `accumulate`로 만든 애니메이션의 효과는 서로 더해진다. CSS 애니메이션에서는 [`animation-composition`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/animation-composition)이 같은 역할을 한다. 그래서 이동 중에 폭이 또 바뀌어도 앞 애니메이션의 남은 거리는 계속 줄어들고 새 애니메이션이 그 위에 더해지므로, 움직임이 끊기지 않는다.

다만 이 애니메이션은 사유 16에 해당해 메인 스레드에서 실행된다. 컴포지터로 옮기려면 `accumulate`를 빼고, 효과를 더하는 작업을 직접 처리해야 한다. 가장 간단한 방법은 이동 중일 때 현재 위치를 읽어 그 위치에서 다시 출발하는 것이다.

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

[`getComputedStyle()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/getComputedStyle)은 메인 스레드에서 계산한 애니메이션의 현재 값을 반환한다(컴포지터가 마지막으로 그린 위치와 정확히 같다는 보장은 없다). 이때 `transform` 값은 키프레임에 적은 `translateX(...)` 모양이 아니라 `matrix(1, 0, 0, 1, -120, 0)` 같은 변환 행렬 문자열로 나온다. [`DOMMatrixReadOnly`](https://developer.mozilla.org/en-US/docs/Web/API/DOMMatrixReadOnly)는 이런 변환 행렬을 다루는 브라우저 내장 객체로, 생성자에 CSS `transform` 문자열을 넘기면 행렬의 각 칸을 속성으로 읽을 수 있다. 가로 이동량은 `m41`에 들어 있고, 2차원 `matrix(a, b, c, d, e, f)`의 `e`와 같은 값이다. 값을 읽기만 하므로 수정할 수 있는 `DOMMatrix` 대신 읽기 전용인 `DOMMatrixReadOnly`를 썼다.

`cancel()`을 호출하면 라벨이 원래 위치로 돌아가므로 그 전에 값을 읽는다. 이렇게 바꾸면 라벨의 애니메이션은 실제로 컴포지터에서 실행되고, 트레이스에서도 라벨의 합성 실패 기록이 사라진다.

## 폭을 6번 바꾸는 동안의 스타일 재계산

재현 페이지에서 막대의 폭을 120px과 360px 사이로 1.1초 간격으로 6번 바꾸면서 트레이스를 기록했다. 막대의 레이아웃 폭은 한 번에 바꾸고, 보이는 폭만 다음 세 가지 방식으로 천천히 늘리거나 줄였다.

| 막대            | 실행되는 스레드 | 구현                                                                                                                                                                                           |
| --------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 커스텀 프로퍼티 | 메인 스레드     | [`@property`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@property)로 등록한 `--dw`를 `accumulate`로 애니메이션하고 `scaleX(calc(1 + var(--dw) / var(--w)))`로 그린다 |
| JS rAF          | 메인 스레드     | [`requestAnimationFrame`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)마다 JavaScript가 남은 이동량을 더해 `transform`을 쓴다                                |
| 컴포지터        | 컴포지터        | `scaleX()` 하나를 `replace`로 재생하고, 이동 중이면 지금 폭에서 다시 출발한다                                                                                                                  |

라벨에는 앞의 두 코드를 그대로 사용했고, 모든 애니메이션은 900ms, `cubic-bezier(0.2, 0, 0, 1)`로 맞췄다.

데모의 초기 설정인 커스텀 프로퍼티 막대에서 라벨의 수정 전후를 비교했다. 라벨의 `compositeFailed`는 수정 전에 16과 80(16과 64를 더한 값)이었지만, 수정 후에는 기록되지 않았다. 막대는 계속 8208(8192와 16)이었다. 그런데 `UpdateLayoutTree`는 341회에서 341회로 횟수가 그대로였고, 합계 시간도 33.7ms에서 31.7ms로 조금 줄었을 뿐이다. 라벨 요소에 `Animation` 사유로 스타일 무효화가 기록된 횟수(`StyleRecalcInvalidationTracking` 이벤트)도 두 경우 모두 335건이었다. 막대를 JavaScript로 움직여도 341회와 343회로 차이가 없었고, 반대로 막대만 컴포지터로 옮기고 라벨을 `accumulate`로 남긴 경우도 341회였다.

6번의 이동은 900ms씩이므로 모두 5.4초가 걸리며, 60Hz로 약 324프레임에 해당한다. 341회는 이 프레임 수와 거의 같으므로 이동하는 동안 프레임마다 재계산이 한 번씩 실행됐다고 보는 것이 자연스럽다. 컴포지터로 옮긴 라벨에도 그만큼 무효화가 기록됐다. 막대와 라벨을 둘 다 컴포지터로 옮겼을 때만 재계산이 41회(라벨의 무효화는 35건), 합계 시간이 3.8ms로 줄었다. 이동 한 번에 7회 정도이므로, 폭을 바꾸고 애니메이션을 시작하고 끝낼 때 발생한 재계산으로 보인다. 라벨만 옮겼을 때는 합계 시간이 2ms 줄었지만 횟수는 그대로였다. 재현 페이지는 요소가 몇 개뿐이므로, 실제 화면에서 이 횟수만큼 재계산하는 데 걸리는 시간은 요소 수와 스타일 규칙에 따라 달라진다.

## 메인 프레임의 요청과 처리

이유를 이해하려면 메인 프레임을 요청하는 조건과 메인 프레임에서 처리하는 작업을 살펴볼 필요가 있다.

메인 프레임을 요청하는 과정에서 `DocumentTimeline::ScheduleNextService()`는 타임라인에 있는 애니메이션마다 다음에 값이 바뀔 때까지 남은 시간을 확인한다. 가장 짧은 값이 40ms(`kMinimumDelay`)보다 작으면 다음 프레임에 갱신을 예약하고, 그렇지 않으면 그 시간보다 40ms 일찍 실행되도록 타이머를 설정한다.[^5] 남은 시간을 반환하는 `Animation::TimeToEffectChange()`에는 다음 분기가 있다.[^6]

```cpp
// If this animation has no effect, we can skip ticking it on main.
if (!HasActiveAnimationsOnCompositor() && !animation_has_no_effect_ &&
    (content_->GetPhase() == Timing::kPhaseActive)) {
  return AnimationTimeDelta();
}
```

컴포지터에서 실행되지 않는 애니메이션이 재생 중이면 0을 반환한다. 그런 애니메이션이 하나라도 있으면 메인 프레임이 매 프레임 예약된다. 컴포지터에서 실행되는 애니메이션은 이 분기를 지나 효과가 다음에 바뀌는 시점, 즉 끝날 때까지의 시간을 반환한다.[^7] 그래서 재생하는 동안에는 메인 프레임을 요청하지 않고, 끝나기 40ms 전부터 몇 프레임만 요청한다. 둘 다 컴포지터에 있을 때 재계산이 41회로 줄어든 것은 이 때문이다.

메인 프레임에서 처리하는 작업은 다음과 같다. 메인 프레임마다 `LocalFrameView::ServiceScrollAnimations()`가 `DocumentAnimations::UpdateAnimationTimingForAnimationFrame()`을 호출하고, 이 함수는 `UpdateAnimationTiming()`으로 문서의 모든 타임라인을 갱신한다.[^8]

타임라인을 갱신하는 `AnimationTimeline::ServiceAnimations()`에서는 갱신이 필요한 모든 애니메이션을 순회하며 `Update()`를 호출한다.[^9]

```cpp
for (Animation* animation : animations) {
  if (!animation->Update(reason))
    animations_needing_update_.erase(animation);
}
```

여기에는 컴포지터에서 실행되는 애니메이션을 건너뛰는 분기가 없다. `Update()`를 거쳐 호출되는 `KeyframeEffect::ApplyEffects()`에서도 현재 시각의 값을 계산한다. 값이 바뀌었으면 대상 요소를 애니메이션 스타일 재계산이 필요한 상태로 표시한다.[^10]

```cpp
if (changed) {
  effect_target_->SetNeedsAnimationStyleRecalc();
}
```

결국 컴포지터 애니메이션은 재생하는 동안 메인 프레임을 직접 요청하지 않을 뿐이다. 다른 이유로 메인 프레임이 실행되면 그 프레임에서 메인 스레드도 값을 계산하고, 값이 바뀌었으면 요소를 스타일 재계산 대상으로 표시한다. 막대가 메인 스레드에서 움직이는 동안에는 막대의 애니메이션으로 매 프레임 메인 프레임이 요청되므로, 라벨을 컴포지터로 옮겨도 라벨의 스타일은 프레임마다 다시 계산된다. 막대를 `requestAnimationFrame`으로 그린 경우도 결과가 같았던 것은, 메인 프레임이 실행되면 요청한 원인과 관계없이 타임라인 전체가 갱신되기 때문이다. 앞의 수정 코드에서 `getComputedStyle()`로 컴포지터 애니메이션의 현재 위치를 읽을 수 있는 것도 메인 스레드에서 이 값을 따로 계산하고 있어서다.

## 메인 스레드가 막힌 400ms 동안의 움직임

재계산이 줄지 않는 것만으로는 손해가 없다. 차이는 처음 데모에서처럼 메인 스레드가 바쁠 때 나타난다. 폭을 120px에서 360px로 바꾸고 150ms 뒤 메인 스레드를 400ms 막은 다음, 프레임마다 막대 끝과 라벨 사이 간격을 측정했다. 아래 차트는 멈춰 있을 때의 간격을 0으로 두고 그 차이를 표시한 것이다.

<Chart src="/charts/composited-follower-animation/jank.json" />

둘 다 메인 스레드에 있으면 메인 스레드가 막힌 400ms 동안 새 프레임이 하나도 녹화되지 않았다(3회 모두 158ms 무렵의 프레임 다음에는 558ms 무렵의 프레임이 기록됐다). 녹화된 프레임도 33개나 34개로, 컴포지터가 포함된 조합의 55개에서 57개보다 적었다. 이 재현 페이지에서는 화면 전체가 멈췄다가 메인 스레드가 막힌 상태에서 벗어나면 막대와 라벨이 함께 다음 위치로 이동했고, 간격은 1px 넘게 달라지지 않았다. 둘 다 컴포지터에 있으면 메인 스레드가 막혀 있어도 컴포지터가 마지막으로 넘겨받은 레이어로 프레임을 계속 만들어 막대와 라벨이 함께 움직인다. 이때도 간격 변화는 1px이었다.

스레드가 서로 다른 조합에서는 컴포지터에 있는 요소만 움직인다. 라벨이 컴포지터에 있으면 막대는 멈춘 채 라벨만 목적지 근처까지 이동해 간격이 125px 벌어진다. 막대가 컴포지터에 있으면 막대만 늘어나 간격이 124px 줄면서 멈춰 있는 라벨을 덮는다. 이동 거리가 240px이므로 절반이 넘는 거리만큼 어긋난 것이다. 메인 스레드가 막힌 상태에서 벗어나면 멈춰 있던 요소가 한 번에 따라붙는다.

둘이 함께 멈추는 것과 하나만 움직이는 것 중 무엇이 나은지는 화면에 따라 다를 수 있다. 다만 따라가는 요소는 대상에 붙어 있는 것이 목적이므로, 개인적으로는 함께 멈추는 편이 덜 어색하다고 생각한다. 라벨이 막대에서 떨어져 혼자 앞서가는 모습은 버벅임보다 더 눈에 띄는 고장처럼 보인다.

## 끼어들기를 처리하는 두 방식의 차이

스레드를 맞춰도 남는 차이가 하나 더 있다. `accumulate`를 빼면서 적용한 "지금 위치에서 다시 출발하기"는 `accumulate`와 움직임이 다르다. 이 차이는 [number-flow 성능 개선기](/2026/10/number-flow-compositor-performance)에서 데모로 다뤘다. `accumulate`의 곡선을 `replace` 애니메이션 하나로 재현하는 방법(남아 있는 이동의 곡선을 모두 더해 키프레임으로 만든다)도 그 글에 적었다. 여기서는 차이를 식으로 나타내고, 막대와 라벨이 서로 다른 방식을 사용할 때 얼마나 어긋나는지 확인한다.

남은 비율은 $R(s)$(시작하고 $s$ms가 지났을 때 아직 남은 이동의 비율)로 나타낸다. 0ms에 폭이 바뀌어 $d_1$만큼, $\tau$ms에 다시 바뀌어 $d_2$만큼 되돌린 위치에서 출발해야 한다고 하면(앞의 코드에서 `d`, 즉 이전 폭에서 새 폭을 뺀 값), $\tau$ 이후 시각 $t$에 마지막 위치에서 떨어진 거리 $x(t)$는 방식에 따라 다르다. `accumulate`에서는 두 애니메이션의 남은 이동을 그대로 더한다.

$$
x_\text{acc}(t) = d_1 R(t) + d_2 R(t - \tau)
$$

다시 출발하는 방식에서는 $\tau$에 남아 있던 $d_1 R(\tau)$를 새 이동량에 더해 곡선 하나로 다시 시작한다.

$$
x_\text{restart}(t) = \bigl(d_1 R(\tau) + d_2\bigr) R(t - \tau)
$$

둘의 차이는 $d_1 \bigl(R(\tau) R(t - \tau) - R(t)\bigr)$로, 끼어든 뒤의 이동량 $d_2$와 관계없이 앞 이동량 $d_1$에 비례한다. 이 글의 easing으로 계산하면 차이는 80ms에 끼어들었을 때 가장 크고, 그로부터 80ms 뒤에 앞 이동량의 22.0%가 된다. 150ms에 끼어들면 최대 14.2%다.

재현 페이지에서 폭을 120px에서 360px로 바꾸고 애니메이션 시간 150ms에 600px로 다시 바꿨다. 보통 속도에서는 애니메이션이 시작되는 프레임이 조합마다 한 프레임씩 어긋나 측정에 잡음이 섞였다. 그래서 CDP [`Animation.setPlaybackRate`](https://chromedevtools.github.io/devtools-protocol/tot/Animation/#method-setPlaybackRate)로 모든 애니메이션을 10배 느리게 실행해 측정하고, 시간은 애니메이션 시간으로 환산했다.

<Chart src="/charts/composited-follower-animation/interrupt.json" />

막대는 커스텀 프로퍼티(`accumulate`)로, 라벨은 컴포지터(다시 출발)로 움직인 조합에서 라벨이 최대 34px 뒤처졌다. 앞 이동량 240px의 14.2%인 계산값 34.0px과 같고, 차트의 실측 선도 모든 구간에서 계산 선과의 차이가 2px 이내다. 막대가 다시 출발하고 라벨이 `accumulate`인 반대 조합은 차트에서 제외했는데, 방향만 반대로 36px 어긋났다. 막대와 라벨이 같은 방식이면 둘 다 메인 스레드(1px)에 있든 둘 다 컴포지터(2px)에 있든 함께 움직였다. 다시 출발하는 방식이 `accumulate`와 다른 곡선을 그려도, 막대와 라벨이 같은 곡선으로 움직이면 서로 어긋나지 않는다.

## 대상이 움직이는 스레드에 맞추기

처음 데모에서 막대를 "컴포지터 (transform)"로 바꾸고 같은 버튼을 누르면, 메인 스레드가 막힌 동안에도 막대와 라벨이 붙은 채 함께 움직인다. 측정에서도 메인 스레드를 막았을 때와 도중에 폭을 다시 바꿨을 때(10배 느리게 측정) 모두 간격 변화가 2px 이하이면서 재계산이 341회에서 41회로 줄어든 조합은 이것 하나뿐이었다. 둘 다 메인 스레드에서 움직인 조합도 함께 움직이기는 했지만 재계산은 341회 그대로였다. 따라가는 애니메이션에서 메인 스레드의 부담을 줄이려면 따라가는 요소보다 따라가는 대상을 먼저 옮겨야 한다.

대상을 옮길 수 없는 경우도 흔하다. JavaScript로 프레임마다 값을 쓰는 애니메이션이나 등록된 커스텀 프로퍼티(사유 8192), `accumulate`(사유 16)로 움직이는 애니메이션은 메인 스레드에 남는다. 이 글의 막대처럼 레이아웃은 한 번에 바꾸고 보이는 크기만 애니메이션하는 구조에서, 대상이 움직이는 동안 라벨이 붙어 있어야 한다면 따라가는 요소만 컴포지터로 옮겨도 재계산은 그대로이고 동기만 깨진다. 따라가는 요소도 메인 스레드에서 대상과 같은 방식으로 애니메이션을 겹치는 편이 낫다. 이 경우 `accumulate`는 없앨 대상이 아니라, 라벨이 막대와 같은 곡선으로 움직이게 하는 수단이다. 대상을 JavaScript로 그리고 있다면 따라가는 요소도 같은 루프에서 같은 값으로 그리는 방법이 있다. 반대로 대상이 잠깐만 움직이고 라벨의 움직임이 훨씬 길다면, 대상이 멈춘 뒤에는 메인 프레임이 실행되지 않으므로 라벨만 옮겨도 그 구간에서는 이득이 있을 것이다.

대상이 `width`처럼 레이아웃 속성 자체를 애니메이션한다면 사정이 다르다. 이때 라벨은 레이아웃만으로 이미 막대 끝에 붙어서 움직이므로 따라가는 애니메이션이 필요 없다. 여기에 앞의 `ResizeObserver` 코드를 적용하면 프레임마다 조금씩 바뀐 폭에 900ms짜리 이동이 하나씩 쌓인다.

대상이 어느 스레드에서 움직이는지는 라이브러리 내부 구현에 가려져 있는 경우가 많아 코드보다 트레이스로 확인하는 편이 확실하다. 이동하는 동안 프레임마다 Recalculate Style이 기록되면 메인 프레임이 실행 중인 것이다. 이때 컴포지터로 옮긴 애니메이션은 메인 스레드의 스타일 재계산을 줄이지 못한다. 트레이스에 `compositeFailed`가 없다는 것으로 알 수 있는 것은 그 애니메이션 하나에 실패 기록이 없다는 사실뿐이고, 같은 프레임에서 메인 스레드가 하는 일까지는 알 수 없다. CPU 감속을 적용하거나 일부러 긴 태스크를 끼워 넣고 둘이 붙어 있는지 확인하면, 스레드가 서로 다른 조합은 데모에서처럼 금방 드러난다.

[^1]: [Stick to compositor-only properties and manage layer count](https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count) (web.dev, 2015). `transform`과 `opacity` 위주로 애니메이션하라는 권고와 그 이유를 설명한다.

[^2]: Chromium `156.0.8078.4`의 [`compositor_animations.h`](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L70-L134)에 사유 목록이 있다. 16은 [87행](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L87), 64는 [93행](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L93), 8192는 [105행](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L105)이다. 64를 판정하는 조건은 [`compositor_animations.cc` L86-L169](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.cc#L86-L169)에 있고, 같은 속성을 움직이는 애니메이션이 이미 끝났더라도 새 애니메이션이 `accumulate`처럼 아래 값을 쓰면 64가 붙는다.

[^3]: [Avoid non-composited animations](https://developer.chrome.com/docs/lighthouse/performance/non-composited-animations) (Chrome for Developers). 합성되지 않은 애니메이션과 그 사유를 보여 주는 감사다.

[^4]: [FLIP Your Animations](https://aerotwist.com/blog/flip-your-animations/) (Paul Lewis, 2015). FLIP이라는 이름과 방식을 처음 정리한 글이다.

[^5]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/animation/document_timeline.cc` L111-L135](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/document_timeline.cc#L111-L135)

[^6]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/animation/animation.cc` L3390-L3394](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/animation.cc#L3390-L3394)

[^7]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/animation/keyframe_effect.cc` L829-L836](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/keyframe_effect.cc#L829-L836). `KeyframeEffect::CalculateTimeToEffectChange()`에서 재생 중인 애니메이션이 끝날 때까지의 시간을 돌려주는 분기다.

[^8]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/frame/local_frame_view.cc` L3998-L4029](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/frame/local_frame_view.cc#L3998-L4029), 같은 태그의 [`third_party/blink/renderer/core/animation/document_animations.cc` L190-L208](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/document_animations.cc#L190-L208)과 [L68-L75](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/document_animations.cc#L68-L75)

[^9]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/animation/animation_timeline.cc` L141-L144](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/animation_timeline.cc#L141-L144)

[^10]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/animation/keyframe_effect.cc` L740-L742](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/keyframe_effect.cc#L740-L742)
