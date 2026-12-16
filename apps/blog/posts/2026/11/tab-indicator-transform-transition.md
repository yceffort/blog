---
title: '탭 인디케이터를 <em>left</em>로 움직이면 목록을 렌더링하는 0.3초 동안 멈춘다'
tags:
  - browser
  - web-performance
  - animation
  - css
  - debugging
published: true
date: 2026-12-01 10:59:00
description: '목록 렌더링이 메인 스레드를 300ms 잡는 동안에도 탭 인디케이터가 끝까지 움직이게 구현하는 방법. left와 width 전환이 멈추는 이유, transform 전환과 그 전제, 레이어 힌트가 바꾸지 못하는 것, 탭 위치를 읽는 시점과 ResizeObserver'
art:
  undraw: progress-indicator
---

아래 화면에서 두 번째 탭(프론트엔드)을 누르면 탭 아래의 2px 막대(인디케이터)가 새 탭 쪽으로 12px쯤 움직이다가 멈춘다. 0.3초 뒤 아래 목록이 새 내용으로 바뀌는 순간, 막대는 남은 35px를 한 번에 건너뛴다.

<LiveDemo src="/demos/tab-indicator-transform-transition/index.html?v=left-width" title="left와 width를 전환하는 인디케이터. 탭을 누르면 조금 가다 멈추고, 목록이 바뀔 때 건너뛴다" height={502} />

이 인디케이터는 `left`와 `width`를 전환해서 움직인다. 탭을 누른 직후 목록 데이터가 도착하면 목록 200줄을 다시 렌더링한다. 여기에 걸리는 300ms 동안 메인 스레드가 다른 일을 하지 못하면서 인디케이터도 멈춘다. 이 상황을 재현하기 위해 각 행을 렌더링할 때 빈 반복문으로 1.5ms를 소비하도록 했다. 데이터 도착은 30ms 타이머로 흉내 냈다.

데모는 이 글 페이지와 같은 메인 스레드를 사용한다. 탭을 누르면 글 페이지도 0.3초 동안 클릭에 반응하지 않는 것을 확인할 수 있다.

이 글에서는 목록 렌더링에 걸리는 시간은 줄일 수 없다고 가정한다. 목록을 렌더링하는 데 시간이 걸리더라도 인디케이터는 끝까지 움직이게 구현하는 것이 목표다. 위치와 너비를 `transform` 하나로 전환하면 되는데, 그 구현이 성립하는 조건과 함께 넣을지 고민하게 되는 레이어 힌트, 탭 위치를 읽는 시점도 같은 방법으로 측정해서 살펴본다.

> 측정은 2026년 12월 1일, Apple M5와 macOS 27.2.1에서 진행했다. Playwright 1.64.1이 설치한 Chromium 156.0.8078.4를 헤드리스로 실행했고, 화면은 430x480, DPR은 1로 설정했다. 소스 인용은 같은 버전의 태그(커밋 [`f842f52e`](https://github.com/chromium/chromium/tree/f842f52ef39fd97b449eb27cff414bf05a98ddce))를 기준으로 했다. 모바일 기기와 다른 브라우저는 검증 범위에서 제외했다.
>
> 예제 페이지(React 18.3.1)와 구현별 코드, 측정 스크립트, 측정값은 [blog-experiments `618b256` tab-indicator-main-thread](https://github.com/yceffort/blog-experiments/tree/618b2569a0ac694491648f66a4cb5fab78b418f6/tab-indicator-main-thread)에 있다. 본문의 데모도 같은 예제 페이지다. 측정 스크립트는 탭을 한 번 누른 뒤 700ms 동안의 트레이스를 분석한다. 브라우저를 실행한 뒤 첫 전환에서만 발생하는 비용을 제외하기 위해, 측정 전에 다른 탭을 두 번 눌러 두었다.
>
> 인디케이터의 위치는 트레이스에 포함된 스크린샷으로 측정했다. 탭 바 맨 아래 2px 줄에서 어두운 픽셀이 이어지는 구간을 인디케이터로, 세로 중앙에서 처음 나타나는 어두운 픽셀을 선택된 탭의 라벨로 판단했다. 라벨은 글자의 획을 기준으로 하므로 탭의 왼쪽 끝과 몇 px 차이가 난다(여섯 번째 탭에서는 12px).
>
> "새 탭 아래에 도착한 시각"은 인디케이터와 라벨 사이의 간격이 최종 값에서 2px 이내, 인디케이터의 너비가 최종 값에서 1.5px 이내가 된 첫 프레임의 시각이다. 오차 없이 최종 값과 완전히 일치하는 프레임을 기준으로 하면, 스크롤이 없는 탭에서 `transform` 전환의 도착은 한 프레임 늦은 194\~209ms(10번, 중앙값 203ms)가 된다. `left`, `width` 전환의 값은 그대로다.
>
> 클릭 처리 중 발생한 강제 계산과 해당 코드의 위치는 트레이스의 `UpdateLayoutTree`, `Layout` 이벤트에 포함된 호출 스택으로 확인했다. 합성 레이어와 합성 이유는 CDP의 `LayerTree` 도메인으로 확인했다. 페이지 안에서 `requestAnimationFrame`으로 위치를 읽는 실험은 따로 진행했다. 두 스레드의 타임라인은 각 구현의 트레이스 한 회차에서 메인 스레드 작업과 합성 스레드의 `DrawFrame`, `DroppedFrame` 이벤트를 추출해 그렸다. 프레임 표에 사용한 회차와는 다르다.

## left와 width로 움직이는 인디케이터

화면 위쪽에는 가로로 스크롤되는 탭 12개가 있고 아래에는 목록 200줄이 있다. 탭을 누르면 두 가지 일이 차례로 일어난다.

1. 누른 즉시 탭이 선택 상태로 바뀌고, 인디케이터가 200ms 동안 새 탭 아래로 이동하기 시작한다. 선택한 탭이 화면 가운데 오도록 탭 바도 부드럽게 스크롤한다.
2. 30ms 뒤 목록 데이터가 도착하고 목록 200줄을 새로 그린다. 줄 하나를 그릴 때 빈 반복문이 1.5ms를 쓰므로 메인 스레드는 약 300ms 동안 이 일만 한다.

인디케이터를 구현할 때 가장 먼저 떠올리는 방법은 선택된 탭의 위치와 너비를 읽어 인디케이터의 `left`와 `width`에 넣고, 두 속성에 전환을 거는 것이다.

```css
.indicator {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 0;
  height: 2px;
  background-color: #111;
  transition:
    left 200ms ease-out,
    width 200ms ease-out;
}
```

```js
useLayoutEffect(() => {
  const bar = barRef.current
  const tab = tabRefs.current[active]
  const left = tab.offsetLeft
  const width = tab.offsetWidth

  const center = left + width / 2 - bar.clientWidth / 2
  bar.scrollTo({left: center, behavior: 'smooth'})
  indicatorRef.current.style.left = `${left}px`
  indicatorRef.current.style.width = `${width}px`
}, [active, tabs])
```

첫 번째 탭에서 두 번째 탭으로 옮길 때, 화면에 실제로 나간 프레임에서 인디케이터의 위치를 읽으면 다음과 같다.

| 클릭 후 | 왼쪽 끝 | 너비 |
| ------- | ------- | ---- |
| 7.4ms   | 24px    | 31px |
| 21.8ms  | 30px    | 38px |
| 38.7ms  | 36px    | 43px |
| 345ms   | 71px    | 78px |

같은 트레이스를 보면 메인 스레드는 클릭 후 32ms부터 333ms까지 하나의 작업을 처리하고 있었다. 38.7ms의 프레임을 마지막으로 약 306ms 동안 새 프레임이 없었고, 다음 프레임에서 인디케이터는 이미 목표 위치에 있었다. 3번 측정한 도착 시각은 345\~346ms였다. 전환 시간은 200ms인데 도착까지는 그보다 145ms가 더 걸렸다.

## 전환이 메인 스레드에서 실행되는 이유

이 현상을 이해하려면 메인 스레드와 합성 스레드의 역할을 구분할 필요가 있다. 메인 스레드는 JavaScript 실행, 스타일 계산, 요소의 위치와 크기를 정하는 레이아웃, 그 결과를 그리는 페인트를 담당한다. 합성 스레드(compositor thread)는 그려진 결과를 합성 레이어 단위로 옮기고 겹쳐서 화면에 표시한다.

애니메이션의 각 프레임에서 이미 그려 둔 레이어의 위치, 크기, 투명도만 바꾼다면 합성 스레드만으로 프레임을 만들 수 있다. 메인 스레드가 다른 작업을 처리하는 동안에도 애니메이션이 계속 움직일 수 있는 이유다. 반면 `left`와 `width`처럼 매 프레임에 레이아웃 계산이 필요한 속성은 메인 스레드를 거쳐야 한다. 위치와 크기의 변화가 요소 배치에 미치는 영향을 다시 계산해야 하기 때문이다.

Chromium 소스에는 합성 스레드에서 처리할 수 있는 애니메이션 속성이 나열돼 있다.[^1]

```cpp
constexpr auto kCompositableProperties = std::to_array<CSSPropertyID>(
    {CSSPropertyID::kBackdropFilter, CSSPropertyID::kFilter,
     CSSPropertyID::kOpacity, CSSPropertyID::kRotate, CSSPropertyID::kScale,
     CSSPropertyID::kTransform, CSSPropertyID::kTranslate,
     // The following are native paint worklet properties and compositor support
     // hinges on having a corresponding paint image generator.
     CSSPropertyID::kBackgroundColor, CSSPropertyID::kClipPath});
```

`transform`, `translate`, `scale`, `rotate`, `opacity`, `filter`, `backdrop-filter`가 있고 `left`와 `width`는 없다.

`left`와 `width`의 전환은 트레이스에 각각 `Animation` 이벤트로 기록된다. 합성 스레드에서 실행할 수 없는 전환에는 실패 사유도 남는다. 다음은 `left` 전환 이벤트의 일부다.

```json
{"name":"Animation","ph":"b","args":{"data":{"displayName":"left","nodeName":"SPAN class='indicator'","state":"running"}}}
{"name":"Animation","ph":"n","args":{"data":{"compositeFailed":8224,"unsupportedProperties":["left"]}}}
```

`width` 전환에도 같은 값이 붙어 있었다. 8224는 `1 << 13`과 `1 << 5`를 더한 값이다. Chromium 소스에서 앞의 것은 `kUnsupportedCSSProperty`, 뒤의 것은 `kTargetHasInvalidCompositingState`라는 이름의 실패 사유다.[^2] 합성 스레드가 지원하지 않는 속성이고, 대상 요소에 합성 레이어도 없다는 뜻이다.

메인 스레드에서 실행되는 전환은 프레임을 만들 때마다 시작 시점부터 경과한 시간으로 현재 값을 계산한다. 목록을 렌더링하는 300ms 동안에는 이 계산을 수행하지 못했다. 다음 프레임을 만들 수 있게 됐을 때는 전환 시간인 200ms가 이미 지난 뒤였으므로, 인디케이터는 곧바로 최종 위치에 그려졌다. 그사이의 프레임이 없어 멈췄다가 건너뛰는 것처럼 보인 것이다.

두 스레드의 작업을 트레이스에서 추출해 시간순으로 표시하면 다음과 같다.

<LiveDemo src="/demos/tab-indicator-transform-transition/timeline.html?v=left-width" title="left와 width를 전환할 때 탭을 누른 뒤 메인 스레드와 합성 스레드가 한 일. 가로축은 클릭 뒤 지난 시간이다" height={370} />

메인 스레드는 목록 렌더링이 시작되기 전에 프레임을 3번 만들었고, 인디케이터의 위치도 이때만 갱신됐다. 이후 목록을 렌더링하는 301ms 동안은 하나의 작업을 계속 처리하느라 새 프레임을 만들지 못했다. 합성 스레드는 약 16.7ms마다 프레임을 시작했지만, 메인 스레드에서 갱신한 위치를 전달받지 못했다. 이 301ms 동안 트레이스에는 프레임을 내보내지 못했음을 나타내는 `DroppedFrame` 이벤트가 17개 기록됐다.

목록 렌더링이 끝난 332ms에 메인 스레드가 다음 프레임을 만들었고, 이 프레임이 화면에 표시된 344ms에 인디케이터는 최종 위치에 도착했다.

## 위치와 너비를 transform으로 표현하기

목록 렌더링 중에도 인디케이터가 움직이려면 전환을 합성 스레드에서 실행할 수 있어야 한다. 이를 위해 위치와 너비를 `transform` 하나로 표현한다.

```css
.indicator {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 1px;
  height: 2px;
  background-color: #111;
  transform: translateX(0) scaleX(0);
  transform-origin: 0 0;
  transition: transform 200ms ease-out;
}
```

```js
useLayoutEffect(() => {
  const bar = barRef.current
  const tab = tabRefs.current[active]
  const left = tab.offsetLeft
  const width = tab.offsetWidth

  const center = left + width / 2 - bar.clientWidth / 2
  bar.scrollTo({left: center, behavior: 'smooth'})
  indicatorRef.current.style.transform = `translateX(${left}px) scaleX(${width})`
}, [active, tabs])
```

인디케이터의 너비를 1px로 고정하고 `scaleX()`로 탭 너비만큼 늘린다. `transform-origin`이 왼쪽 끝이므로 `translateX()`로 이동한 위치에서 오른쪽으로 늘어난다.

초기값을 `scaleX(0)`으로만 쓰지 않고 `translateX(0) scaleX(0)`으로 선언한 이유는 전환 전후의 함수 목록을 맞추기 위해서다. 명세에서는 두 목록을 앞에서부터 비교한다. 이름이 같거나 같은 기본 함수에서 파생된 함수라면 각각 보간한다. 예를 들어 `translateX()`와 `translateY()`는 모두 `translate()`에서 파생됐다. 이 조건을 만족하지 않는 짝을 만나면, 남은 함수들을 행렬로 합쳐 보간한다.[^3]

함수 목록을 맞추면 `translateX()`와 `scaleX()`가 각각 보간되므로, 중간 프레임의 위치와 너비가 `left`와 `width`를 전환할 때와 같아진다.

<LiveDemo src="/demos/tab-indicator-transform-transition/index.html?v=transform&set=left-width,transform&hint=compare" title="transform 전환과 left, width 전환. transform 전환은 목록이 바뀌기 전에 인디케이터가 먼저 도착한다" height={532} />

같은 방법으로 측정한 프레임은 다음과 같다. 프레임은 약 16.5ms 간격으로 표시됐고, 표에는 일부만 옮겼다.

| 클릭 후 | 왼쪽 끝 | 너비 |
| ------- | ------- | ---- |
| 7.2ms   | 24px    | 31px |
| 20.9ms  | 30px    | 38px |
| 32.3ms  | 36px    | 43px |
| 65.1ms  | 47px    | 54px |
| 97.9ms  | 56px    | 63px |
| 131.3ms | 64px    | 70px |
| 164.6ms | 69px    | 76px |
| 181.3ms | 71px    | 77px |
| 198ms   | 71px    | 78px |

메인 스레드는 이번에도 32ms부터 333ms까지 목록을 렌더링하고 있었지만, 프레임은 계속 표시됐다. 처음 세 프레임의 위치와 너비는 `left`, `width` 전환과 같았다. `transform` 전환에는 합성 실패가 기록되지 않았고, 클릭 후 700ms 동안 발생한 메인 스레드의 레이아웃은 4번에서 1번으로 줄었다. 남은 한 번은 목록 렌더링에 필요한 레이아웃이었다.

인디케이터의 도착 시각은 3번 측정했을 때 179\~188ms였다. 같은 조건에서 10번 더 측정한 결과는 178\~192ms(중앙값 187ms)였다. 최종 위치와 너비도 `left`, `width` 전환과 같은 71px, 78px였다.

두 구현의 타임라인을 나란히 비교하면 차이가 더 분명하다.

<LiveDemo src="/demos/tab-indicator-transform-transition/timeline.html?v=both" title="left, width 전환과 transform 전환에서 메인 스레드와 합성 스레드가 한 일" height={634} />

두 구현에서 메인 스레드가 수행한 작업은 거의 같았고, 목록 렌더링에도 똑같이 301ms가 걸렸다. `transform` 전환에서는 그동안 합성 스레드가 프레임을 11번 그렸으며 `DroppedFrame`은 기록되지 않았다. 긴 작업이 시작되기 전인 3.5ms에 새 스타일과 전환이 합성 스레드에 전달됐기 때문에, 이후의 프레임은 메인 스레드를 거치지 않고 만들 수 있었다. 메인 스레드가 새 스타일을 계산해 합성 스레드에 전달하는 이 단계를 커밋이라고 한다.

### 탭 바가 함께 스크롤될 때

탭 바가 함께 스크롤될 때는 `left`, `width` 전환의 증상이 더 눈에 띈다. 첫 번째 탭에서 여섯 번째 탭을 선택하면 탭 바가 162px 스크롤된다. 이때 선택된 탭의 라벨과 인디케이터의 가로 위치를 비교했다.

| 클릭 후        | 선택된 탭의 라벨 | 인디케이터 왼쪽 끝 |
| -------------- | ---------------- | ------------------ |
| 8.1ms          | 365px            | 24px               |
| 36ms           | 349px            | 94px               |
| 65.6ms         | 309px            | 54px               |
| 84.1ms         | 266px            | 11px               |
| 131.8\~231.8ms | 220px → 203px    | 화면 밖            |
| 343.8ms        | 203px            | 191px              |

목록을 렌더링하는 동안에도 스크롤은 계속돼 라벨이 왼쪽으로 움직였다. 하지만 메인 스레드에서 실행되는 인디케이터의 전환은 멈춰 있었다. 인디케이터는 조금 이동한 상태에서 탭 바와 함께 화면 왼쪽 밖으로 사라졌다가, 344ms에 새 탭 아래에 나타났다.

이 탭 바의 스크롤이 멈추지 않은 이유는 Chromium이 `scrollTo({behavior: 'smooth'})`로 만든 스크롤 애니메이션을 합성 스레드에서 실행했기 때문이다.[^4]

```cpp
    bool sent_to_compositor = false;
    if (!scrollable_area_->ShouldScrollOnMainThread()) {
      auto animation = cc::KeyframeModel::Create(
          animation_curve_->Clone(),
          cc::AnimationIdProvider::NextKeyframeModelId(),
          cc::AnimationIdProvider::NextGroupId(),
          cc::KeyframeModel::TargetPropertyId(
              cc::TargetProperty::SCROLL_OFFSET));
      if (AddAnimation(std::move(animation))) {
        sent_to_compositor = true;
        run_state_ = RunState::kRunningOnCompositor;
      }
    }
```

메인 스레드에서 스크롤해야 하는 영역이 아니라면, Chromium은 스크롤 위치를 변경하는 애니메이션을 합성 스레드에 추가한다. 추가하지 못했을 때만 메인 스레드에서 실행한다. 이 탭 바는 합성 레이어로 스크롤되는 영역이므로 합성 스레드에서 처리됐다.

한 번의 탭 선택으로 시작한 두 애니메이션이 서로 다른 스레드에서 실행되고 있었다. 스크롤은 합성 스레드에서 계속 진행되는 동안 인디케이터는 메인 스레드의 작업이 끝나기를 기다려야 했다. `transform` 전환에서는 둘 다 합성 스레드에서 실행된다. 3번 측정한 결과 모두 인디케이터가 스크롤 중에도 계속 움직여 210\~218ms에 새 탭 아래에 도착했다. 최종 위치와 스크롤 값은 두 구현이 같았다.

## 레이어 힌트로 바꿀 수 없는 것

`left`와 `width` 전환을 그대로 두고 인디케이터를 합성 레이어로 만들면 해결되지 않을까 하는 생각이 들 수 있다. 레이어를 만드는 방법으로 자주 쓰이는 `will-change`와 3D 변환을 각각 더해서 측정했다.

### `will-change: left, width`

`will-change`는 요소에 어떤 변화가 있을지 브라우저에 미리 알리는 속성이다. 명세에서는 쌓임 맥락(stacking context)과 컨테이닝 블록을 생성하는 경우를 제외하면 요소에 직접적인 효과가 없는 렌더링 힌트로 설명한다.[^5] `transform`처럼 설정에 따라 쌓임 맥락이나 컨테이닝 블록을 만드는 속성은 이 예외에 해당하지만, `width`와 `left`는 해당하지 않는다. 힌트를 받아 무엇을 준비할지는 브라우저가 결정한다.

Chromium은 특정 속성에 대한 힌트를 받으면 합성 레이어를 미리 만든다. 어떤 속성을 대상으로 하는지는 다음 코드에서 확인할 수 있다.[^6]

```cpp
      case CSSPropertyID::kOffsetPath:
      case CSSPropertyID::kOffsetPosition:
      case CSSPropertyID::kTop:
      case CSSPropertyID::kLeft:
      case CSSPropertyID::kBottom:
      case CSSPropertyID::kRight:
        has_will_change_other = true;
        break;
      default:
        break;
    }
  }
  // kWillChangeOther is needed only when none of the explicit kWillChange*
  // reasons are set.
  if (reasons.empty() && has_will_change_other) {
    reasons.Put(CompositingReason::kWillChangeOther);
  }
```

이 `switch`의 앞부분에는 `opacity`, `transform`, `filter` 등에 해당하는 합성 이유가 나열돼 있다. 인용한 부분을 보면 `top`, `left`, `bottom`, `right`는 `kWillChangeOther`를 합성 이유로 사용한다. `width`는 목록에 없어 `default`로 처리된다.

인디케이터에 각 속성을 따로 적용한 뒤 합성 레이어 목록을 확인해도 같은 결과가 나온다.

| 인디케이터에 건 속성              | 인디케이터의 합성 레이어    |
| --------------------------------- | --------------------------- |
| 없음                              | 없음                        |
| `will-change: left, width`        | 있음(`WillChangeOther`)     |
| `will-change: width`              | 없음                        |
| `will-change: left`               | 있음(`WillChangeOther`)     |
| `will-change: transform`          | 있음(`WillChangeTransform`) |
| `transform: translate3d(0, 0, 0)` | 있음                        |
| `transform: translateX(0)`        | 없음                        |

`will-change: left, width`에서 레이어 생성을 유도한 속성은 `left`였다. `width`만 지정했을 때는 레이어가 생기지 않았다.

이 힌트를 더한 구현에서 두 전환의 `compositeFailed`는 8224에서 8192가 됐다. 대상 요소에 합성 레이어가 없다는 사유는 사라졌지만, 지원하지 않는 속성이라는 사유는 그대로 남았다. 인디케이터는 3번 모두 343\~346ms에 도착했다. `will-change`는 레이어를 만들었을 뿐, `left`와 `width` 전환을 합성 스레드로 옮기지는 못했다.

### `transform: translate3d(0, 0, 0)`

3D 변환으로 요소를 별도의 합성 레이어로 만드는 방법은 오래전부터 사용해 왔다. `translate3d(0, 0, 0)`을 더하면 인디케이터는 합성 레이어가 된다. 그러나 `left`와 `width` 전환은 여전히 8192로 합성에 실패했고, 인디케이터도 3번 모두 344\~347ms에 목표 위치에 나타났다.

<LiveDemo src="/demos/tab-indicator-transform-transition/index.html?v=left-width-will-change&set=left-width,left-width-will-change,left-width-translate3d&hint=hints_hint" title="left, width 전환에 레이어 힌트를 더한 구현. 힌트가 있어도 인디케이터는 같은 곳에서 멈춘다" height={532} />

별도의 합성 레이어가 있다고 해서 해당 요소의 애니메이션까지 합성 스레드에서 실행되는 것은 아니다. 레이어는 그려진 결과를 따로 보관하는 단위다. 레이아웃 속성이 매 프레임 달라진다면, 레이어가 있더라도 값의 계산은 메인 스레드가 해야 한다.

### `will-change: transform`

반대로 `transform` 전환에는 `will-change: transform`을 넣을 필요가 있는지 확인했다. 앞의 표에서 봤듯이 이 값은 인디케이터의 합성 레이어를 미리 만들어 준다.

`will-change: transform`이 없어도 `transform` 전환은 합성 스레드에서 실행됐다. 진행 중인 `transform` 애니메이션이 있으면 Chromium이 `kActiveTransformAnimation`을 합성 이유로 지정해 레이어를 만들기 때문이다.[^7]

항상 `will-change: transform`을 설정하는 구현을 따로 만들어 10번 측정해 봤다. 도착 시각은 176\~192ms(중앙값 187ms)로, 설정하지 않았을 때의 178\~192ms(중앙값 187ms)와 같은 범위였다. 다만 움직이지 않을 때의 레이어 수가 달라졌다. 힌트가 없으면 인디케이터는 전환 중에만 레이어가 되지만, 힌트가 있으면 멈춰 있을 때도 레이어가 유지됐다. 이 화면에서는 전체 레이어 수가 7개에서 8개로 늘었다. 측정에서 개선을 확인하지 못했으므로 이 설정은 넣지 않아도 된다고 판단했다.

## 긴 작업보다 먼저 끝나야 하는 커밋

`transform` 전환도 시작 시점에는 메인 스레드의 처리가 필요하다. 전환을 합성 스레드에 전달하는 커밋보다 긴 작업이 먼저 시작되면, 전환은 작업이 끝난 뒤에야 시작된다.

목록 데이터가 30ms 뒤에 도착하는 기본 조건에서는 커밋이 먼저 끝났다. 지연을 0ms로 줄여서도 측정했다. 탭 클릭을 처리하는 작업에서 0ms 타이머로 목록 렌더링을 예약한 경우다. 해당 트레이스 한 회차를 시간순으로 정리하면 다음과 같다.

| 클릭 후 | 스레드 | 일어난 일                         |
| ------- | ------ | --------------------------------- |
| 0ms     | 메인   | 클릭 처리(2.4ms). 0ms 타이머 예약 |
| 2.7ms   | 메인   | 프레임 시작                       |
| 3.7ms   | 메인   | 커밋                              |
| 3.9ms   | 메인   | 타이머 실행. 목록 렌더링 시작     |
| 4.5ms   | 합성   | 첫 프레임을 그림                  |
| 7ms     | 합성   | 다음 프레임 시작                  |

클릭 처리가 끝난 뒤 메인 스레드는 타이머보다 프레임을 먼저 처리했다. 커밋은 목록 렌더링 시작보다 0.2ms 앞섰다.

마우스 클릭과 타이머 안에서 호출한 `click()`을 두 구현에서 각각 3번씩, 총 12번 측정했다. 11번은 커밋이 긴 작업의 시작보다 0.3\~0.7ms 빨랐다. 나머지 1번은 목록 렌더링이 먼저 시작됐고, 첫 커밋은 312ms로 밀렸다. 이 회차는 `left`, `width` 전환을 측정하던 중에 나와서 결과에 영향이 없었다. 하지만 `transform` 전환에서 같은 순서가 되면 인디케이터는 목록 렌더링이 끝난 뒤에야 출발한다. `transform` 전환을 측정한 6번에서는 모두 커밋이 먼저였고 인디케이터는 192\~224ms에 도착했다. 시간 차이가 1ms에도 못 미치므로, 다른 기기나 조건에서 항상 같은 순서를 기대하기는 어렵다.

목록을 클릭과 같은 작업 안에서 바로 렌더링하면 순서가 항상 바뀐다. 데이터가 이미 캐시에 있어 탭 선택과 목록 갱신을 한 번에 렌더링하는 경우다.

|                      | 긴 작업          | 첫 커밋 | 도착       |
| -------------------- | ---------------- | ------- | ---------- |
| `left`, `width` 전환 | 클릭 직후\~308ms | 309ms   | 486\~497ms |
| `transform` 전환     | 클릭 직후\~308ms | 309ms   | 494\~496ms |

이 경우에는 `transform` 전환에서도 목록 렌더링 중에 인디케이터가 움직이지 못한다. 두 구현 모두 목록 렌더링이 끝난 뒤인 314ms의 프레임부터 이동을 시작해 200ms 동안 움직였다. 아래 데모에서 스위치를 켜고 두 구현을 비교할 수 있다.

<LiveDemo src="/demos/tab-indicator-transform-transition/index.html?v=transform&set=left-width,transform&sync=1&hint=sync_hint" title="목록을 클릭과 같은 작업에서 그리면 transform 전환도 늦게 출발한다" height={568} />

이 경우에는 목록 렌더링을 시작하는 시점을 조정해, 전환을 합성 스레드에 전달하는 커밋이 먼저 끝나도록 해야 한다. `transform` 전환이 효과를 내려면 목록 렌더링 전에 전환이 합성 스레드로 넘어가 있어야 한다는 전제가 필요하다.

## 탭 위치를 읽는 시점

앞의 구현은 탭을 선택할 때마다 선택된 탭의 `offsetLeft`와 `offsetWidth`를 읽는다. `offsetLeft`를 읽으면 브라우저가 미뤄 둔 스타일과 레이아웃 계산을 즉시 수행할 수 있다(강제 동기 레이아웃). 그래서 탭 위치를 한 번 측정해 기억해 두고, 선택할 때는 기억한 값을 쓰도록 바꾸고 싶어진다.

```js
// 탭 목록이 바뀔 때만 위치를 재서 기억해 둔다
const positions = useRef([])
useLayoutEffect(() => {
  positions.current = tabRefs.current.map((tab) => ({
    left: tab.offsetLeft,
    width: tab.offsetWidth,
  }))
}, [tabs])

useLayoutEffect(() => {
  const bar = barRef.current
  const {left, width} = positions.current[active]

  const center = left + width / 2 - bar.clientWidth / 2
  bar.scrollTo({left: center, behavior: 'smooth'})
  indicatorRef.current.style.transform = `translateX(${left}px) scaleX(${width})`
}, [active, tabs])
```

두 구현을 같은 방법으로 10번씩 측정했다.

선택할 때마다 읽는 구현에서 클릭 처리 중 강제로 실행된 계산은 스타일 계산 한 번(0.22\~0.36ms)이었고, 레이아웃 계산은 없었다. 호출 스택을 확인해 보니 `tab.offsetLeft`를 읽는 줄이 이 계산을 유발했다. 위치를 기억해 두는 구현에서도 스타일 계산 한 번(0.21\~0.30ms)이 그대로 발생했다. 이번에는 탭 바의 너비를 읽는 `bar.clientWidth`가 계산을 유발했다.

`clientWidth`도 `offsetLeft`처럼 필요한 스타일과 레이아웃 계산을 마친 뒤 값을 반환한다. Chromium의 두 구현은 값을 계산하기 전에 같은 함수를 호출한다.[^8][^9]

```cpp
  GetDocument().UpdateStyleAndLayoutForNode(this,
                                            DocumentUpdateReason::kJavaScript);
  if (const auto* box = GetLayoutBox()) {
```

```cpp
int HTMLElement::OffsetTopOrLeft(bool top) {
  GetDocument().UpdateStyleAndLayoutForNode(this,
                                            DocumentUpdateReason::kJavaScript);
```

위는 `Element::clientWidth()`, 아래는 `offsetLeft`의 구현이다. 미뤄 둔 계산이 있으면 먼저 호출한 함수에서 처리하고, 그 뒤에 호출한 함수는 계산된 값을 사용한다. 탭의 선택 상태가 바뀌면서 필요해진 스타일 계산은 어느 구현에서든 한 번은 수행해야 한다. 탭 위치를 읽지 않아도 탭 바의 너비를 읽을 때 같은 계산이 실행되므로 계산량은 줄지 않았다.

인디케이터의 도착 시각에서도 차이를 확인하지 못했다. 선택할 때마다 읽는 구현은 178\~192ms(중앙값 187ms), 기억해 두는 구현은 175\~194ms(중앙값 181ms)였다.

### 글꼴 크기가 바뀔 때

반면 위치를 기억해 두면 탭의 크기가 바뀐 뒤 인디케이터의 위치가 맞지 않게 된다. 탭을 선택한 상태에서 라벨의 글꼴을 18px에서 24px로 키운 뒤, 다음 탭을 눌러 위치와 너비의 차이를 측정했다.

|                      | 글꼴이 바뀐 직후         | 다음 탭을 누른 뒤        |
| -------------------- | ------------------------ | ------------------------ |
| 선택할 때마다 읽는다 | 왼쪽 10.5px, 너비 25.8px | 왼쪽 0.3px, 너비 0.3px   |
| 위치를 기억해 둔다   | 왼쪽 10.5px, 너비 25.8px | 왼쪽 36.3px, 너비 15.3px |

글꼴이 바뀐 직후에는 두 구현 모두 인디케이터가 어긋났다. 선택할 때마다 읽는 구현은 다음 탭을 누를 때 맞춰졌지만, 기억해 두는 구현은 탭 목록이 바뀔 때까지 어긋난 상태로 남았다. 위치를 기억해 둬도 계산량과 도착 시각은 개선되지 않았고, 크기 변경 후의 동작만 나빠졌다.

화면이 바뀌는 모든 상황에서 위치가 달라지는 것은 아니었다. 세로 390x844에서 탭을 선택한 뒤 가로 844x390으로 회전했을 때는 어느 구현에서나 인디케이터와 탭의 차이가 이전과 같은 0.4px였다. 탭의 위치는 탭 목록 내부의 좌표이므로 화면 폭이 바뀌어도 유지됐다. 글꼴 크기 변경과 화면 회전은 구분해서 볼 필요가 있었다.

### 바뀐 직후까지 맞추려면

선택할 때마다 읽는 구현에서도 글꼴이 바뀐 직후부터 다음 탭을 누르기 전까지는 인디케이터가 선택된 탭과 10.5px 어긋나 있다. 시스템의 글꼴 크기 설정을 따르는 화면이라면 실제로 발생할 수 있는 문제다. 각 탭에 `ResizeObserver`를 등록하고 크기가 바뀔 때 인디케이터를 다시 맞추면 해결할 수 있다.

```js
const activeRef = useRef(active)
activeRef.current = active

// 탭의 크기가 바뀌면 인디케이터를 다시 맞춘다
useEffect(() => {
  const observer = new ResizeObserver(() => {
    const tab = tabRefs.current[activeRef.current]
    indicatorRef.current.style.transform = `translateX(${tab.offsetLeft}px) scaleX(${tab.offsetWidth})`
  })
  tabRefs.current.forEach((tab) => observer.observe(tab))
  return () => observer.disconnect()
}, [tabs])
```

이렇게 했을 때 글꼴 변경 직후의 차이는 왼쪽 0.5px, 너비 0.2px로 줄었다. 10번 측정한 도착 시각은 176\~192ms(중앙값 187ms)로 다른 구현과 같았다.

<LiveDemo src="/demos/tab-indicator-transform-transition/index.html?v=transform&set=transform,transform-cached,transform-observer&font=1&hint=font_hint" title="글꼴 크기가 바뀐 뒤의 인디케이터. 탭을 고르고 글꼴을 키운 다음 다른 탭을 눌러 본다" height={568} />

`ResizeObserver`는 목록 렌더링 중의 움직임과는 관련이 없고, 글꼴이 바뀐 직후부터 다음 선택까지의 어긋남을 없애는 용도다. 넣는다면 확인할 동작이 늘어난다. `ResizeObserver`는 관찰을 시작할 때도 콜백을 호출한다. 이 구현에서는 페이지를 연 직후 콜백이 한 번 실행됐다. 탭이 추가되거나 삭제될 때 관찰 대상을 어떻게 갱신할지, 전환 중 크기가 바뀌면 어떻게 보이는지도 별도로 확인해야 한다.

## 페이지 안의 JavaScript로 확인하기 어려운 차이

구현 결과를 확인하는 방법도 중요하다. 페이지 안에서 `requestAnimationFrame`마다 `getBoundingClientRect()`로 위치를 기록하면, 이 조건에서는 두 구현의 차이를 확인할 수 없다. 같은 클릭을 JavaScript와 스크린샷으로 동시에 기록한 결과는 다음과 같다. 위치는 인디케이터의 왼쪽 끝을 기준으로 했다.

|                      | 페이지 안에서 읽은 값                                | 스크린샷에서 읽은 값                                                                    |
| -------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `left`, `width` 전환 | 11.8ms 24px, 28.7ms 30px, 338.3ms 36px, 339.1ms 71px | 17ms 24px, 34ms 30px, 343.9ms 36px, 346.3ms 71px                                        |
| `transform` 전환     | 16ms 24px, 339.9ms 30px, 341.1ms 71px                | 21ms 24px, 56.7ms 30px, 84.9ms 42px, 118ms 52px, 151.3ms 60px, 184.7ms 67px, 218ms 71px |

페이지 안에서 기록한 위치는 두 구현이 비슷하다. 조금 이동한 뒤 300ms 넘게 기록이 없고, 이후 71px가 된다. 메인 스레드가 목록을 렌더링하는 동안 `requestAnimationFrame` 콜백을 실행할 수 없기 때문이다. `transform` 전환의 스크린샷에서는 인디케이터가 218ms에 이미 도착했지만, 339.9ms에 JavaScript로 읽은 위치는 30px였다. 메인 스레드가 실행되지 못한 동안 합성 스레드가 화면에 표시한 중간 위치는 이 기록으로 확인할 수 없다.

그래서 이 글에서는 트레이스에 포함된 스크린샷을 기준으로 위치를 측정했다. 메인 스레드가 멈춘 동안의 출력 프레임은 페이지 안의 JavaScript로 샘플링할 수 없기 때문이다. 이 동작을 테스트할 때도 같은 제약을 고려해야 한다. 긴 작업 전후의 위치만 비교해서는 그사이에 인디케이터가 부드럽게 움직였는지 검증할 수 없다.

## 전환하는 속성이 실행되는 스레드를 정한다

`left`와 `width`를 전환하는 인디케이터가 0.3초 멈춘 원인은 전환에 필요한 계산이 메인 스레드에서 실행된다는 데 있었다. 목록 200줄을 렌더링하는 301ms 동안 이 계산을 수행할 수 없어 중간 프레임을 만들지 못했다. 위치와 너비를 `transform`으로 표현하면 전환이 합성 스레드에서 실행된다. 목록 렌더링 시간은 301ms로 같았지만 인디케이터의 도착 시각은 345\~346ms에서 178\~192ms로 줄었다.

`will-change: left, width`나 `translate3d(0, 0, 0)`으로 인디케이터를 합성 레이어로 만들어도 `left`와 `width` 전환은 메인 스레드에 남았고, 도착 시각도 그대로였다. `transform` 전환에 `will-change: transform`을 더했을 때도 도착 시각은 같았고 레이어만 하나 늘었다.

`transform` 전환에는 전제가 있다. 목록 렌더링 전에 전환이 커밋으로 합성 스레드에 전달돼 있어야 한다. 목록을 클릭과 같은 작업에서 렌더링하면 `transform` 전환도 494\~496ms에 도착하므로, 이때는 목록 렌더링의 시작 시점을 조정해야 한다.

탭의 위치는 선택할 때 읽는 것으로 충분했다. 위치를 기억해 둬도 강제 스타일 계산은 탭 바의 너비를 읽을 때 그대로 발생했고, 글꼴 크기가 바뀐 뒤에는 인디케이터가 어긋난 채로 남았다. 글꼴이 바뀐 직후부터 다음 선택까지의 10.5px까지 맞춰야 한다면 그때 `ResizeObserver`를 더하면 된다.

[^1]: [Chromium `f842f52e` `third_party/blink/renderer/core/animation/compositor_animations.cc` L78-L84](https://github.com/chromium/chromium/blob/f842f52ef39fd97b449eb27cff414bf05a98ddce/third_party/blink/renderer/core/animation/compositor_animations.cc#L78-L84)

[^2]: [Chromium `f842f52e` `third_party/blink/renderer/core/animation/compositor_animations.h` L90-L105](https://github.com/chromium/chromium/blob/f842f52ef39fd97b449eb27cff414bf05a98ddce/third_party/blink/renderer/core/animation/compositor_animations.h#L90-L105)

[^3]: [CSS Transforms Module Level 1, W3C Candidate Recommendation 2019-02-14, 11. Interpolation of Transforms](https://www.w3.org/TR/2019/CR-css-transforms-1-20190214/#interpolation-of-transforms)

[^4]: [Chromium `f842f52e` `third_party/blink/renderer/core/scroll/programmatic_scroll_animator.cc` L164-L177](https://github.com/chromium/chromium/blob/f842f52ef39fd97b449eb27cff414bf05a98ddce/third_party/blink/renderer/core/scroll/programmatic_scroll_animator.cc#L164-L177)

[^5]: [CSS Will Change Module Level 1, W3C Candidate Recommendation Draft 2022-05-05, 2. Hinting at Future Behavior: the will-change property](https://www.w3.org/TR/2022/CRD-css-will-change-1-20220505/#will-change)

[^6]: [Chromium `f842f52e` `third_party/blink/renderer/core/paint/compositing/compositing_reason_finder.cc` L121-L138](https://github.com/chromium/chromium/blob/f842f52ef39fd97b449eb27cff414bf05a98ddce/third_party/blink/renderer/core/paint/compositing/compositing_reason_finder.cc#L121-L138)

[^7]: [Chromium `f842f52e` `third_party/blink/renderer/core/paint/compositing/compositing_reason_finder.cc` L570-L572](https://github.com/chromium/chromium/blob/f842f52ef39fd97b449eb27cff414bf05a98ddce/third_party/blink/renderer/core/paint/compositing/compositing_reason_finder.cc#L570-L572)

[^8]: [Chromium `f842f52e` `third_party/blink/renderer/core/dom/element.cc` L2651-L2653](https://github.com/chromium/chromium/blob/f842f52ef39fd97b449eb27cff414bf05a98ddce/third_party/blink/renderer/core/dom/element.cc#L2651-L2653)

[^9]: [Chromium `f842f52e` `third_party/blink/renderer/core/html/html_element.cc` L4372-L4374](https://github.com/chromium/chromium/blob/f842f52ef39fd97b449eb27cff414bf05a98ddce/third_party/blink/renderer/core/html/html_element.cc#L4372-L4374)
