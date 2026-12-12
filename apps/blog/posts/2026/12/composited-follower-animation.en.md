---
title: 'Why Moving Only the Label That Follows a Bar to the <em>Compositor</em> Does Not Reduce Style Recalculation'
tags:
  - browser
  - web-performance
  - animation
  - debugging
published: true
date: 2026-12-12 18:03:00
description: 'If you move only the animation that follows another element to the compositor, style recalculation does not go down, and the follower drifts away from its target when the main thread is busy. This post explains why and what to move first.'
art:
  undraw: walking-together
---

The demo below has a blue bar with a red label attached to its end. When the bar's width changes, the bar grows slowly to the new width and the label moves along with it, staying attached to the end. In the initial setting the bar moves on the main thread and the label moves on the compositor. In this state, press "Change, then block the main thread for 400ms" and the bar stops partway while only the label travels on to near its destination.

<LiveDemo src="/demos/composited-follower-animation/index.html?lang=en" title="You can put the bar and the label on the main thread or the compositor and change the width. The button that blocks the main thread freezes this whole page for 400ms" height={707} />

The label moves on the compositor because of a change made for performance. The label originally used an animation that adds its effect with [`composite: 'accumulate'`](https://developer.mozilla.org/en-US/docs/Web/API/KeyframeEffect/composite), and Chrome does not hand that kind of animation to the compositor. Since the trace records a compositing failure, removing `accumulate` and switching to the default `replace` is a natural choice. After the change, the warning does go away.

But when I counted style recalculations in the same trace, the number had not dropped at all. While the width changed 6 times, `UpdateLayoutTree` (the step DevTools shows as Recalculate Style) ran 341 times both before and after the change. Style recalculation on the main thread stayed the same, and the only new thing was that the bar and the label drift apart when the main thread is blocked. In this post I trace the reason in the Chromium source and look at what to base the decision on when moving an animation that follows another element to the compositor.

> Source quotes are based on the Chromium `156.0.8078.4` tag (commit [`f842f52e`](https://github.com/chromium/chromium/tree/f842f52ef39fd97b449eb27cff414bf05a98ddce)). Measurements were taken on December 12, 2026, on Apple Silicon macOS, running Chromium 156.0.8078.4 as installed by Playwright 1.64.1 in headless mode.
>
> The repro page, the measurement script (`measure.mjs`), the interruption model (`model.mjs`) and the measured values are in [blog-experiments `fdc7074` composited-follower-animation](https://github.com/yceffort/blog-experiments/tree/fdc70746cd783e1df2f81c00471fd8df1c39e05c/composited-follower-animation). Each combination was measured 3 times and the median is used, with the order of combinations reversed in the second repetition. The trace categories are `devtools.timeline`, `blink.animations` and `disabled-by-default-devtools.timeline.invalidationTracking`.
>
> The gap between the bar and the label is the number of pixels between the bar's right end and the label's left end in frames received through CDP [`Page.startScreencast`](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast). On the measurement page the label covers only the top of the bar, so the bar's end can still be read from the lower rows even when the two overlap.
>
> Of the main thread's work, only style recalculation (`UpdateLayoutTree`) was measured. Other steps such as paint and commit were not compared.

## Table of Contents

## Terms used in this post

Here are short definitions of the terms used repeatedly in this post. The roles of the main thread and the compositor are covered in more detail in [the tab indicator post](/2026/11/tab-indicator-transform-transition).

| Term                                    | Meaning                                                                                                                                                                                  |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main thread                             | The renderer thread that runs JavaScript, style calculation, layout and paint. While a long task runs, it cannot do anything else                                                        |
| Compositor                              | A separate thread that stacks the layers handed over by the main thread into screen frames. Also called the compositor thread, it keeps producing frames when the main thread is blocked |
| Main frame                              | The bundle of work the main thread does for one frame on screen. It includes updating animation values, style recalculation, layout and paint, and does not run when nothing has changed |
| Style recalculation                     | The step that recomputes the CSS values applied to elements. The DevTools Performance panel shows it as Recalculate Style, and the trace records it as `UpdateLayoutTree`                |
| Invalidation                            | Marking an element so that its style is recomputed in the next recalculation                                                                                                             |
| Compositor animation                    | An animation the main thread hands to the compositor, which then computes its value every frame. Only some properties, such as `transform` and `opacity`, can be handed over             |
| Compositing failure (`compositeFailed`) | The reason value Chrome records in the trace when it cannot hand an animation to the compositor                                                                                          |
| `composite`                             | How the Web Animations API combines an animation's value with the underlying value. The default `replace` takes the place of the underlying value, and `accumulate` adds to it           |
| FLIP                                    | A technique that changes the layout in one step, offsets the change with `transform`, then animates that offset back to 0                                                                |
| Following animation                     | An animation that moves along with changes in another element's size or position (the target). In this post the bar is the target and the label follows                                  |
| Interruption                            | A new change arriving before an animation ends, so that the remaining movement and the new movement have to be joined                                                                    |

## The fix that moved the label to the compositor

Animations of properties such as `transform` and `opacity`, which only change position or transparency without repainting the layer, can be handed from the main thread to the compositor. The compositor then computes the value every frame and applies it to the layer, so the animation keeps moving even when the main thread is busy. The long-standing advice to limit animations to compositor-only properties comes from this property.[^1]

Not every `transform` animation can be handed to the compositor, though. Chromium checks conditions before handing it over and records the reasons it could not as bit flags.[^2] The value is recorded as `compositeFailed` on the trace's `Animation` events, and the Lighthouse audit Avoid non-composited animations shows it as well.[^3] This post deals with three reasons: 16 (`kEffectHasNonReplaceCompositeMode`, the composite mode is not `replace`), 64 (`kTargetHasIncompatibleAnimations`, another animation on the same element animates the same property) and 8192 (`kUnsupportedCSSProperty`, a property the compositor does not handle).

An animation that follows another element, like the label at the end of the bar, is usually built with FLIP. FLIP stands for First, Last, Invert, Play. You record the first position, change the layout to move the element to its last position, offset the difference with `transform`, and then play an animation that reduces that offset to 0.[^4] The layout changes only once, and the movement is handled by `transform`. The demo's label originally followed the bar's width changes with the following code.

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

The width is read from the [`borderBoxSize`](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserverEntry/borderBoxSize) that [`ResizeObserver`](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver) delivers. It is a layout size, so it is not affected by the `transform` applied to the bar. The label starts from a position offset by the width change and returns to its original position. If the bar's visible width grows along the same curve, the label moves while staying attached to the end of the bar.

The `composite` option of [`Element.animate()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/animate) decides how the value computed by the animation is combined with the underlying value. The default `replace` replaces the underlying value, while `add` and `accumulate` add to it. When the label only moves with `translateX()`, as in this post, the two give the same result, but for values such as `scale()` they combine differently. When several animations are applied to the same element, the result of one animation becomes the underlying value of the next, so the effects of animations created with `accumulate` add up. In CSS animations, [`animation-composition`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/animation-composition) plays the same role. So even if the width changes again during a move, the remaining distance of the earlier animation keeps shrinking and the new animation is added on top, and the movement does not break.

However, this animation falls under reason 16 and runs on the main thread. To move it to the compositor, you have to remove `accumulate` and do the adding yourself. The simplest way is to read the current position during a move and start again from there.

```js
let animation

// inside the ResizeObserver callback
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

[`getComputedStyle()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/getComputedStyle) returns the current value of the animation as computed on the main thread (there is no guarantee that it exactly matches the position the compositor last drew). The `transform` value comes back not in the `translateX(...)` form written in the keyframes but as a transformation matrix string such as `matrix(1, 0, 0, 1, -120, 0)`. [`DOMMatrixReadOnly`](https://developer.mozilla.org/en-US/docs/Web/API/DOMMatrixReadOnly) is a built-in browser object for working with such matrices: pass a CSS `transform` string to its constructor and you can read each entry of the matrix as a property. The horizontal translation is in `m41`, which is the same value as `e` in the 2D `matrix(a, b, c, d, e, f)`. Since the value is only read, the read-only `DOMMatrixReadOnly` is used instead of the mutable `DOMMatrix`.

Calling `cancel()` sends the label back to its original position, so the value is read before that. With this change the label's animation really does run on the compositor, and its compositing failure record disappears from the trace.

## Style recalculation across six width changes

On the repro page I recorded a trace while changing the bar's width between 120px and 360px 6 times at 1.1-second intervals. The bar's layout width changes in one step, and only its visible width grows or shrinks slowly in one of the following three ways.

| Bar             | Thread it runs on | Implementation                                                                                                                                                                                            |
| --------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Custom property | Main thread       | Animates `--dw`, registered with [`@property`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@property), with `accumulate` and draws it as `scaleX(calc(1 + var(--dw) / var(--w)))` |
| JS rAF          | Main thread       | On every [`requestAnimationFrame`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame), JavaScript adds up the remaining movement and writes `transform`                       |
| Compositor      | Compositor        | Plays a single `scaleX()` with `replace`, and restarts from the current width if a move is in progress                                                                                                    |

The label uses the two code samples above as they are, and every animation is set to 900ms with `cubic-bezier(0.2, 0, 0, 1)`.

With the custom property bar, the demo's initial setting, I compared the label before and after the fix. The label's `compositeFailed` was 16 and 80 (16 plus 64) before the fix and was not recorded after it. The bar stayed at 8208 (8192 plus 16) throughout. Yet `UpdateLayoutTree` went from 341 to 341, unchanged, and the total time only dropped slightly, from 33.7ms to 31.7ms. The number of style invalidations recorded on the label element with the `Animation` reason (`StyleRecalcInvalidationTracking` events) was also 335 in both cases. Moving the bar with JavaScript made no difference either, at 341 and 343, and moving only the bar to the compositor while leaving the label on `accumulate` also gave 341.

The 6 moves take 900ms each, 5.4 seconds in total, which is about 324 frames at 60Hz. Since 341 is close to that frame count, it is natural to read it as one recalculation per frame during the moves, and the label moved to the compositor had the same number of invalidations recorded. Only when both the bar and the label were moved to the compositor did recalculation drop to 41 (35 invalidations on the label) and the total time to 3.8ms. That is about 7 per move, which looks like the recalculation from changing the width and from starting and ending the animations. Moving only the label cut the total time by 2ms but left the count unchanged. The repro page has only a few elements, so how much time this count turns into on a real screen depends on the number of elements and the style rules.

## Requesting and running main frames

To understand why, we need to look at the conditions under which main frames are requested and the work done in a main frame.

On the request side, `DocumentTimeline::ScheduleNextService()` checks, for each animation on the timeline, how much time remains until its value next changes. If the shortest of those is under 40ms (`kMinimumDelay`), it schedules an update for the next frame, and otherwise it sets a timer to fire 40ms before that time.[^5] `Animation::TimeToEffectChange()`, which returns the remaining time, has the following branch.[^6]

```cpp
// If this animation has no effect, we can skip ticking it on main.
if (!HasActiveAnimationsOnCompositor() && !animation_has_no_effect_ &&
    (content_->GetPhase() == Timing::kPhaseActive)) {
  return AnimationTimeDelta();
}
```

If an animation that is not running on the compositor is playing, it returns 0. If there is even one such animation, a main frame is scheduled every frame. An animation running on the compositor gets past this branch and returns the time until its effect next changes, that is, until it ends.[^7] So while it plays, it does not request main frames, and it requests only a few frames starting 40ms before it ends. This is why recalculation dropped to 41 when both were on the compositor.

Here is the work done in a main frame. In every main frame, `LocalFrameView::ServiceScrollAnimations()` calls `DocumentAnimations::UpdateAnimationTimingForAnimationFrame()`, which updates every timeline in the document through `UpdateAnimationTiming()`.[^8]

`AnimationTimeline::ServiceAnimations()`, which updates a timeline, loops over every animation that needs an update and calls `Update()`.[^9]

```cpp
for (Animation* animation : animations) {
  if (!animation->Update(reason))
    animations_needing_update_.erase(animation);
}
```

There is no branch here that skips animations running on the compositor. `KeyframeEffect::ApplyEffects()`, which is reached through `Update()`, also computes the value at the current time. If the value has changed, it marks the target element as needing an animation style recalculation.[^10]

```cpp
if (changed) {
  effect_target_->SetNeedsAnimationStyleRecalc();
}
```

In the end, a compositor animation only refrains from requesting main frames itself while it plays. When a main frame runs for some other reason, the main thread computes its value in that frame too, and if the value has changed it marks the element for style recalculation. While the bar moves on the main thread, the bar's animation requests a main frame every frame, so even after the label is moved to the compositor, the label's style is recalculated every frame. The bar drawn with `requestAnimationFrame` gave the same result because once a main frame runs, the whole timeline is updated regardless of what requested it. This is also why the fixed code can read the compositor animation's current position with `getComputedStyle()`: the main thread computes that value separately.

## Movement while the main thread is blocked for 400ms

Recalculation not going down costs nothing by itself. The difference shows up when the main thread is busy, as in the first demo. I changed the width from 120px to 360px, blocked the main thread for 400ms after 150ms, and measured the gap between the bar's end and the label in every frame. The chart below shows the change from the resting gap, which is set to 0.

<Chart src="/charts/composited-follower-animation/jank.en.json" />

When both were on the main thread, not a single new frame was recorded during the 400ms the main thread was blocked (in all 3 runs, the frame at about 158ms was followed by the frame at about 558ms). The number of recorded frames was also 33 or 34, fewer than the 55 to 57 in the combinations involving the compositor. On this repro page the whole screen stopped, and once the main thread was no longer blocked the bar and the label moved to their next positions together, with the gap changing by no more than 1px. When both are on the compositor, the compositor keeps producing frames from the layers it last received even while the main thread is blocked, so the bar and the label move together. The gap changed by 1px in this case too.

In the combinations where the two run on different threads, only the element on the compositor moves. When the label is on the compositor, the bar stays put while the label alone travels to near its destination, and the gap widens by 125px. When the bar is on the compositor, only the bar grows, the gap shrinks by 124px, and the bar covers the stopped label. The move is 240px, so they drifted apart by more than half of it. Once the main thread is no longer blocked, the element that had stopped catches up in one jump.

Whether it is better for the two to stop together or for one of them to keep moving may depend on the screen. But since the point of a following element is to stay attached to its target, I personally think stopping together looks less odd. A label that detaches from the bar and runs ahead on its own looks more like something broken than like stutter.

## Two ways of handling an interruption

Even with the threads matched, one more difference remains. "Restart from the current position", which replaced `accumulate`, does not move the same way as `accumulate`. That difference was covered with a demo in [the number-flow performance post](/2026/10/number-flow-compositor-performance), along with a way to reproduce the `accumulate` curve with a single `replace` animation (add up the curves of all remaining moves and turn them into keyframes). Here I write the difference as a formula and check how far the bar and the label drift apart when they use different methods.

Let $R(s)$ be the remaining fraction ($s$ms after the start, the fraction of the move that is still left). Suppose the width changes at 0ms so that the element has to start $d_1$ away, and again at $\tau$ms so that it has to start $d_2$ away (the `d` in the code above, the previous width minus the new width). Then the distance $x(t)$ from the final position at a time $t$ after $\tau$ depends on the method. With `accumulate`, the remaining movements of the two animations are simply added.

$$
x_\text{acc}(t) = d_1 R(t) + d_2 R(t - \tau)
$$

The restarting method adds $d_1 R(\tau)$, what was left at $\tau$, to the new movement and starts again on a single curve.

$$
x_\text{restart}(t) = \bigl(d_1 R(\tau) + d_2\bigr) R(t - \tau)
$$

The difference between the two is $d_1 \bigl(R(\tau) R(t - \tau) - R(t)\bigr)$, which is proportional to the earlier movement $d_1$ and does not depend on the movement $d_2$ after the interruption. With this post's easing, the difference is largest for an interruption at 80ms, reaching 22.0% of the earlier movement 80ms later. For an interruption at 150ms, the maximum is 14.2%.

On the repro page I changed the width from 120px to 360px and changed it again to 600px at 150ms of animation time. At normal speed, the frame on which animations start differed by one frame between combinations, which added noise to the measurement. So I slowed every animation down 10 times with CDP [`Animation.setPlaybackRate`](https://chromedevtools.github.io/devtools-protocol/tot/Animation/#method-setPlaybackRate) and converted the time back to animation time.

<Chart src="/charts/composited-follower-animation/interrupt.en.json" />

In the combination where the bar moved with a custom property (`accumulate`) and the label with the compositor (restart), the label fell behind by up to 34px. That matches the computed 34.0px, which is 14.2% of the earlier 240px movement, and the measured line in the chart stays within 2px of the model line over its whole length. The opposite combination, where the bar restarts and the label uses `accumulate`, is left out of the chart, and it drifted apart by 36px in the opposite direction. When the bar and the label used the same method, they moved together, whether both were on the main thread (1px) or both on the compositor (2px). Even if the restarting method draws a different curve from `accumulate`, the bar and the label do not drift apart as long as they move on the same curve.

## Matching the thread the target moves on

In the first demo, switch the bar to "Compositor (transform)" and press the same button: the bar and the label now move together, attached, even while the main thread is blocked. In the measurements too, this was the only combination where the gap changed by 2px or less both when the main thread was blocked and when the width changed again midway (measured at 10x slower), while recalculation dropped from 341 to 41. The combination with both on the main thread also moved together, but recalculation stayed at 341. To reduce the main thread's load in a following animation, you need to move the target before the follower.

It is common not to be able to move the target. Animations that JavaScript writes every frame, and animations driven by a registered custom property (reason 8192) or `accumulate` (reason 16), stay on the main thread. In a structure like this post's bar, where the layout changes in one step and only the visible size is animated, if the label has to stay attached while the target moves, moving only the follower to the compositor leaves recalculation unchanged and only breaks the sync. It is better to keep the follower on the main thread as well and layer its animation the same way as the target's. In that case `accumulate` is not something to remove but the means that makes the label move on the same curve as the bar. If JavaScript draws the target, you can also draw the follower in the same loop with the same values. Conversely, if the target moves only briefly and the label's movement is much longer, main frames stop running once the target stops, so moving only the label probably pays off for that stretch.

Things are different when the target animates a layout property such as `width` directly. The label is then already attached to the end of the bar through layout alone, so no following animation is needed. Adding the `ResizeObserver` code above in that case stacks up one 900ms move for every slightly changed width, frame after frame.

Which thread the target moves on is often hidden inside a library's implementation, so checking it in a trace is more reliable than reading code. If Recalculate Style is recorded every frame during a move, main frames are running. In that case an animation moved to the compositor does not reduce style recalculation on the main thread. The absence of `compositeFailed` in the trace only tells you that that one animation has no failure record, not what the main thread does in the same frame. If you apply CPU throttling or deliberately insert a long task and check whether the two stay attached, a combination running on different threads shows up quickly, just as in the demo.

[^1]: [Stick to compositor-only properties and manage layer count](https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count) (web.dev, 2015). Explains the advice to animate mainly `transform` and `opacity` and the reasons for it.

[^2]: The list of reasons is in [`compositor_animations.h`](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L70-L134) at Chromium `156.0.8078.4`. 16 is on [line 87](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L87), 64 on [line 93](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L93) and 8192 on [line 105](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.h#L105). The conditions for 64 are in [`compositor_animations.cc` L86-L169](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/compositor_animations.cc#L86-L169): even if an animation on the same property has already finished, 64 is set when the new animation uses the underlying value, as `accumulate` does.

[^3]: [Avoid non-composited animations](https://developer.chrome.com/docs/lighthouse/performance/non-composited-animations) (Chrome for Developers). An audit that shows animations that were not composited and the reasons why.

[^4]: [FLIP Your Animations](https://aerotwist.com/blog/flip-your-animations/) (Paul Lewis, 2015). The post that first described the name and the technique.

[^5]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/animation/document_timeline.cc` L111-L135](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/document_timeline.cc#L111-L135)

[^6]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/animation/animation.cc` L3390-L3394](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/animation.cc#L3390-L3394)

[^7]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/animation/keyframe_effect.cc` L829-L836](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/keyframe_effect.cc#L829-L836). The branch of `KeyframeEffect::CalculateTimeToEffectChange()` that returns the time until a playing animation ends.

[^8]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/frame/local_frame_view.cc` L3998-L4029](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/frame/local_frame_view.cc#L3998-L4029), and [`third_party/blink/renderer/core/animation/document_animations.cc` L190-L208](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/document_animations.cc#L190-L208) and [L68-L75](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/document_animations.cc#L68-L75) at the same tag

[^9]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/animation/animation_timeline.cc` L141-L144](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/animation_timeline.cc#L141-L144)

[^10]: [Chromium `156.0.8078.4` `third_party/blink/renderer/core/animation/keyframe_effect.cc` L740-L742](https://github.com/chromium/chromium/blob/156.0.8078.4/third_party/blink/renderer/core/animation/keyframe_effect.cc#L740-L742)
