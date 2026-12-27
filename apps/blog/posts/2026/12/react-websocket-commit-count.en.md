---
title: 'How Many Times Does <em>React</em> Commit for 4,000 WebSocket Messages?'
tags:
  - react
  - web-performance
  - browser
  - debugging
  - async
published: true
date: 2026-12-27 19:32:00
description: 'I called setState 4,000 times, once per message, and there were 602 commits. When I cut that to 121 with requestAnimationFrame, trades actually appeared one frame later. I put counters in the scheduling code of react-dom 19.2.8 and matched them against a Chrome trace to find the reason for both results.'
series: 'How a WebSocket Trade Reaches the Screen'
seriesOrder: 5
art:
  undraw: react
---

I called `setView` 4,000 times, and React committed only 602 times. I received 4,000 trades (records of a completed deal) over WebSocket in 2 seconds, changed the state every time a message arrived, and counted how many times changes were applied to the DOM (commits) in the list component's `useLayoutEffect`. I never turned on batching or set an interval. When I ran the same code two more times, it was 572 and 573.

Something stranger happened when I reduced commits myself. Instead of calling `setView` for every message, I called it just once per frame in a `requestAnimationFrame` callback. Commits dropped to 121, but trades actually appeared about a frame later. The p95 (the value at 95% from the shortest) of the time until a trade first appeared in the recording went from 31-33ms to about 48ms. I changed the state right before the screen was drawn, so why did it not appear on that screen?

When I matched React's code against a Chrome trace, both came down to how React schedules rendering.

There were only 602 commits because, when a previously scheduled render has not run yet, React processes the state changes that follow in that same render. In this experiment, if you only call `setView` inside a frame callback, React 19.2.8 schedules rendering and committing as a separate task. That task can start only after Chromium runs the frame callback and finishes the step that draws this screen, so it was one frame late. So for a screen that changes often over WebSocket, I think it is better to start with code that calls `setView` once per frame, and use `flushSync` once inside the callback only when you really need that one frame.

> I ran this on an Apple M5 with macOS, Node.js 24.20.0, a React 19.2.8 production build, and headless Chromium 156.0.8078.4 from Playwright 1.64.1. The screen is 448 × 522 CSS pixels with a device pixel ratio of 1, and the server and the browser ran on the same machine. I used Codex to write and run the experiment code. React code is cited from the published `react-dom@19.2.8` and `scheduler@0.27.0`. The measurement code and per-run records are in the [experiment files](/demos/rendering-every-trade/experiment.zip). After extracting them, running `python3 pipeline-report.py` recomputes the numbers in this post in the lines starting with `lanes`, `trace`, and `recovery`. The times for trade No. 200 come out below the line starting with `100-0-queue-0`.

## Table of Contents

## Does Each Message Get Committed Before the Next?

According to [the steps for receiving a message in the WebSocket specification](https://websockets.spec.whatwg.org/#feedback-from-the-protocol), the browser queues a task when it receives a message. If the connection is still open, this task fires the `message` event. Even if 20 trades come in within the same millisecond, if 20 messages were sent, my event handler runs 20 times. Then does it finish the commit each time, after leaving the handler and before handling the next message?

A local server sent 20 trades every 10ms, each as a separate message. That is 4,000 in 2 seconds. It is far more than the Samsung Electronics trades received in November, but I matched the rate in part 3, which assumed a moment when trades are unusually concentrated. The screen has 96 cells, four columns of 24 rows, and the row component is wrapped in `React.memo`. The state changes at one of two times. When changing it for every message, I pass the latest 96 each time. When changing it for every frame, the `requestAnimationFrame` callback takes up to 48 trades not yet shown and keeps 96 including those already taken. For both, I ran calling `setView` as is and wrapping it in [`flushSync`](https://react.dev/reference/react-dom/flushSync) 3 times each.

I used a recording to check whether trades appeared on the screen. I attached a small mark to each row that encodes the trade number as a color, and read the colors back into numbers from PNGs received through the Chrome DevTools Protocol. The time until a trade first appears runs from just before the server sent it to the recorded frame where its number first shows up. The method and its limits are described in detail in [part 3](/en/2026/12/rendering-every-trade).

## What Happens When Work Is Already Scheduled?

Here is what happens, in order, when `setView` is called for every message.

1. When the `message` event handler calls `setView`, React puts the change in a queue and schedules a microtask.
2. When the handler ends, microtasks run before moving on to the next message. At normal priority, it does not render here. It only schedules a task that will render.
3. If the next message is handled before that task, the microtask runs again too. This time there is already a task scheduled at the same priority, so it does not schedule a new one.
4. When the scheduled task gets its turn, it renders and commits all the changes queued up to that point together.

I checked this order one step at a time in React's code.

In `cjs/react-dom-client.production.js` of `react-dom@19.2.8`, the function `useState` returns is `dispatchSetState`. It uses `requestUpdateLane` to pick the lane for this change. A lane is a bit used to decide which changes to process together and what to process first. In this build, a state change at normal priority is 32, and one that needs synchronous processing is 2.

Which of the two does a WebSocket event fall under? It was not called during rendering and did not go through `startTransition`, so `requestUpdateLane` goes down to `resolveUpdatePriority`. If a priority has already been set, that value is used first. If not, it checks `window.event`. When there is no event, as in a `requestAnimationFrame` callback, it is 32, and when the event type is `message`, as in a WebSocket handler, `getEventPriority` looks once more at the scheduler's current priority. If normal or low priority comes out here, it returns 32. Being a WebSocket does not by itself make every call 32.

`dispatchSetStateInternal` puts the state change in the queue and reaches `ensureRootIsScheduled` through `scheduleUpdateOnFiber`. Here the root to process is added to a list. If no microtask has been scheduled yet to check this list, it schedules one. Up to this point, even though the 96 rows for the next list are decided, nothing has been written to the DOM.

`processRootScheduleInMicrotask`, which runs in the microtask, calls `scheduleTaskForRootDuringMicrotask` for each root. Here it finds the next lane to process among the waiting work. You can see the following two lines in this file.[^1]

```js
currentTime = suspendedLanes & -suspendedLanes
if (currentTime === root.callbackPriority) return currentTime
```

The published file reuses variable names. By this line, `suspendedLanes` holds the return value of `getNextLanes`. `currentTime` has also just been given only the rightmost set bit of that value. For example, if 32 and 128 are both set, `160 & -160` gives 32. **If the priority of the work to process now equals the priority of the callback already scheduled, it returns here.** Nothing up to this point has compared the interval between the two messages.

When it gets past this branch and schedules new work, it binds the root to `performWorkOnRootViaSchedulerTask` and hands it to the scheduler. In `cjs/scheduler.production.js` of `scheduler@0.27.0`, used in this experiment, the path that asks the browser for a chance to run is `MessageChannel`. It sends `postMessage(null)` to a port and runs `performWorkUntilDeadline` on the other side. If the next WebSocket message is handled first while this task is still waiting, the microtask that runs after it returns at the second line above.

I counted whether it really takes this branch. `hooks.mjs` in the [experiment files](/demos/rendering-every-trade/experiment.zip) inserts counters in memory, when esbuild reads the production files, at places such as the branch above and the line that schedules a new callback. It checks that each target string is found in exactly one place, and it also keeps the hash of the files before modification. Recording and Chrome tracing were off for these runs. The first run was tallied as follows.

| How the state changed      | Calls | Lane | Reused existing callback | Newly scheduled async callbacks | Commits |
| -------------------------- | ----: | ---: | -----------------------: | ------------------------------: | ------: |
| Every message              | 4,000 |   32 |                    3,398 |                             602 |     602 |
| Every frame                |   121 |   32 |                        0 |                             121 |     121 |
| Every message, `flushSync` | 4,000 |    2 |                        0 |                               0 |   4,000 |
| Every frame, `flushSync`   |   121 |    2 |                        0 |                               0 |     121 |

In the next two runs, calling it for every message reused the existing callback 3,428 and 3,427 times. Even with the same 4,000 calls, the number of commits changed with how many more changes of the same priority came in before the next chance to run.

You cannot generalize that the counters all add up to the number of calls either. In the first row, `processRootScheduleInMicrotask` ran 4,602 times. This microtask is also scheduled when a commit finishes, so it equals 4,000 state changes plus 602 commits. In the second row, 121 root callbacks were newly scheduled, but the scheduler sent a message to the port 122 times. These values were counted in different places. There is also a branch that cancels an already scheduled callback when there is another root or more urgent work comes in along the way.

## Where Is No. 1, Which Was Never Committed?

Does reusing the existing callback mean the later state changes were thrown away? When `updateReducerImpl` in `react-dom-client.production.js` goes through the pending changes, it uses the following `basicStateReducer` for `useState`.[^2]

```js
function basicStateReducer(state, action) {
  return 'function' === typeof action ? action(state) : action
}
```

Here I passed an object to `setView` every time. If the object passed in the first call has one row, No. 1, and the second object has only one row, No. 2, then processing the two changes in order leaves only No. 2 in the final result. The `rows` of the second object actually passed is `[trade 2, trade 1]`. That is because the event handler had already put them in `history`. No. 1 can be shown even though React never commits the first object. If you passed a function that takes the previous state and adds a row, you would have to follow the other branch in the code above.

This time I went back to the build without counters and left `performance.mark` in three places. I kept the call number assigned to each change request separate from the trade number. If you take 48 at a time, the end of the list can be No. 48 even on the first call.

```js
// 목록을 바꿀 때
mark('set', call)
if (sync) flushSync(() => publish(snapshot))
else publish(snapshot)
mark('returned', call)

// 목록을 그리는 컴포넌트 안에서
useLayoutEffect(() => {
  if (view) mark('commit', view.call)
}, [view])
```

From the Chrome trace I picked only the same main thread of the renderer where these marks were made. In the first run that changed the state for every message, the second call came 416μs after the first. The call number of the first commit mark, which appeared at 1,562μs, was 2. The first `Paint` was at 3,898μs. Two rows went into the first commit together. Call No. 1 has no commit mark, but trade No. 1 could be found on the recorded screen.

## Does a Change Made Inside requestAnimationFrame Appear on This Screen?

It was because of this question that I left one more mark in the code above, right after `setView` returns. Below is the beginning of the first run that takes up to 48 per frame. Times are counted from just before the first `setView` call, and `FireAnimationFrame` is the section where the browser runs `requestAnimationFrame` callbacks.

|  Elapsed | What happened in the Chrome trace                       |
| -------: | ------------------------------------------------------- |
|      0μs | First state change requested, with trades up to No. 5   |
|    113μs | Returned from `setView`                                 |
|    134μs | First `FireAnimationFrame` section ends                 |
|    141μs | `PrePaint` starts                                       |
|  1,250μs | First `useLayoutEffect` runs                            |
| 10,859μs | Next `FireAnimationFrame` section starts                |
| 10,882μs | Second state change requested, with trades up to No. 32 |
| 10,898μs | Returned from `setView`                                 |
| 11,036μs | `Layout` starts                                         |
| 11,870μs | `Paint` starts                                          |
| 12,897μs | Second `useLayoutEffect` runs                           |

The waiting screen (`Waiting`) had already been drawn before the WebSocket connected. In the first callback, `setView` did not change the DOM, so there was nothing to draw. So at 141μs it went through `PrePaint`, the preparation step before drawing, but there was no `Layout` or `Paint` at that point. Only at 1,250μs was there a record of committing up to No. 5. The interval between the first two callbacks was short at 10.9ms, but the median callback interval in this run was about 16.7ms.

By the time the second callback had run, up to which number was the list that was drawn first? The request to draw up to No. 32 had already finished. But the commit for that request was marked more than 1ms after `Paint` started. The end of the list committed up to just before that is No. 5.

In this experiment, Chromium runs frame callbacks within one rendering step and goes on to do the layout and drawing it needs. The normal update path of React 19.2.8, checked above, goes through a microtask and schedules a separate task with `MessageChannel`. That task cannot cut into the rendering step in progress. So the list up to No. 32 requested through this path cannot be committed in the same frame.

I read the first run wrapped in `flushSync(() => publish(snapshot))` the same way. This time the commit was marked at 1,129μs, and `flushSync` returned at 1,273μs. The first callback section ended at 1,288μs. Then `Layout` started at 1,444μs and `Paint` at 2,562μs.

In `cjs/react-dom.production.js` of `react-dom@19.2.8`, `flushSync` clears the transition information and sets the priority of changes to 2 while it runs the callback. In `finally` it restores the previous values and processes the synchronous work. That is why the lane counted earlier changed from 32 to 2. Across three runs, I checked 363 frame callbacks for each method. The number of times a commit was marked inside the callback section was 0 when simply called, and 363 with `flushSync`.

<LiveDemo src="/demos/rendering-every-trade/figures.en.html?view=trace" title="The first 15ms of two runs on the same scale. Purple circles are the times marked in useLayoutEffect. The number of trades received by the second change request differed between runs, 32 and 20." height={492} />

## 4,000 Synchronous Commits Became 121 Screens in the Recording

If you count `Paint` events here, you get yet another number. Inside the `Paint` that starts at 11,870μs in the first run, there is one more `Paint` that starts at 11,879μs. You must not count that as two screens. Instead, for each `Paint` start I took the call number attached to the last commit up to that point, and counted the same number only once. I put this value next to what was read from the PNGs. These are ranges over three runs, and because they were run separately without the counters inside React, the number of commits when changing for every message differs slightly from the 602 above.

| How the state changed      | Commits | Calls left as the last commit before `Paint` | PNGs with trades | Trades found | p95 until first shown |
| -------------------------- | ------: | -------------------------------------------: | ---------------: | -----------: | --------------------: |
| Every message              | 556-601 |                                          121 |              121 |        4,000 |           30.9-32.5ms |
| Every message, `flushSync` |   4,000 |                                          121 |              121 |        4,000 |           31.3-31.6ms |
| Every frame                |     121 |                                          121 |          120-121 |        4,000 |           47.8-48.2ms |
| Every frame, `flushSync`   |     121 |                                          121 |              121 |        4,000 |           31.4-31.9ms |

The 120 in the third row bothered me. The end of the list just before `Paint` went No. 3,731, No. 3,760, No. 3,800. In the recording, No. 3,731 is followed by No. 3,800. The screen whose last row was No. 3,760 cannot be found. But the list that ends at No. 3,800 starts at No. 3,705. No. 3,732 through 3,760 are all still in that one screen. **You can see the effect of keeping rows across two updates in a record that is missing one screen in the middle.** Even tracing up to `Paint`, I cannot tell whether the composited result was presented on a monitor.

Changing for every message and changing for every frame differ not only in when the call is made but also in how trades are put in the list. Could it be late because taking 48 at a time left a backlog? In this experiment, which sent 20 every 10ms, at most 40 trades came in between callbacks, so none were left untaken. In the last row, which takes up to 48 in the same way and only adds `flushSync`, p95 went back to 31.4-31.9ms.

Forcing synchronous processing for every message increased the time spent running scripts in this 2-second experiment from 139.1-141.4ms to 590.9-622.2ms. There is no matching difference in the number found in the recording or in the wait. Processing synchronously just once per frame is different. Script execution time is similar at 47.8-54.2ms and 46.3-54.2ms, while p95 until first shown dropped by about one frame.

In exchange, the p95 length of the `FireAnimationFrame` section went from 0.061-0.100ms to 0.484-0.797ms. I added React's work to what has to finish before the next screen is drawn. Of the 363 callbacks, 8 went over 1ms, and the longest was 3.847ms. I did not check how much this time would grow on a screen that also has an order book, a chart, and an order form. As [the React docs](https://react.dev/reference/react-dom/flushSync#caveats) explain, `flushSync` may also process work that was waiting outside the callback.

Fewer commits do not always mean less script execution time either. In [the experiment that drew one-minute candles](/en/2026/12/websocket-trade-candles), 100 per second were sent evenly, and even though commits dropped from 100 to about 60 per second, script execution time rose from 32.3ms to 37.4ms per second. The screen layout, the device, and the CPU throttling also differ, so the sending interval alone cannot explain this difference.

## When One Frame Changes the Result

Even when `setView` was called as is for every message, p95 until first shown was 30.9-32.5ms. Looking at time alone, there seems to be no reason to use `requestAnimationFrame`, but script execution time was 139.1-141.4ms, close to three times that of changing once per frame. Calling `flushSync` once per frame took 46.3-54.2ms of script execution, and 31.4-31.9ms until first shown.

In [part 4](/en/2026/12/websocket-trade-batching), I sent 200 every 100ms and 1,000 every 500ms, and counted the trades found in the recorded list within 100ms of being sent. Both are 2,000 per second.

I looked at the first run that sent 200 every 100ms by trade number. Only 6 had arrived by the first callback, so the end of the list moved in the order No. 6, 54, 102, 150, 198, 200. If all 200 had been there from the start, five would have been enough, but the last two waited for a sixth callback. For No. 200, the state change was requested 79ms after sending and committed after 81ms. It first appeared in the recording after 111.48ms.

If you bring this forward by one frame, can you see everything up to No. 200 within 100ms? I ran each condition three more times, keeping 96 rows in the list and adding up to 48 at a time. For normal updates, I called `setView` inside the callback, and for synchronous updates, I wrapped that call in `flushSync`.

| Sending schedule  | Rows kept on screen | Update method | Found in the recording | Within 100ms | Longest time among those found |
| ----------------- | ------------------: | ------------- | ---------------------: | -----------: | -----------------------------: |
| 200 every 100ms   |                  96 | Normal        |                  8,000 |  7,685-7,690 |                  109.0-110.0ms |
| 200 every 100ms   |                  96 | Synchronous   |                  8,000 |        8,000 |                    94.8-95.5ms |
| 1,000 every 500ms |                  96 | Normal        |            7,734-7,785 |  1,317-1,364 |                  365.6-371.1ms |
| 1,000 every 500ms |                  96 | Synchronous   |            7,743-7,961 |  1,694-1,934 |                  352.4-355.5ms |

When sending 200 at a time, synchronous updates got all 8,000 within 100ms in all three runs. When sending 1,000 at a time, bringing it forward by one frame still fell short of 2,000.

In the runs that sent every 500ms, the number of trades whose commit finished within 100ms was similar, at 2,341-2,351 when `setView` was called as is and 2,335-2,357 when wrapped in `flushSync`. The remaining 5,600 or so were waiting their turn in the queue that takes 48 at a time. What `flushSync` shortened is the time after the commit. The median from commit to first appearing in the recording dropped from 31.2ms to 15.7-15.8ms. Even so, 423-641 trades were committed within 100ms but appeared later than that in the recording, or could not be found at all. Cases where the recording missed a screen in the middle, as seen in [part 3](/en/2026/12/rendering-every-trade), may be mixed in here. Either way, far more trades are left in the queue, so in this case it is better to start by changing the number of rows shown at a time or the interval at which the server sends.

I would start with code that calls `setView` once per frame. When there really are trades that miss a set time by one frame, and I have confirmed that the `requestAnimationFrame` callback finishes quickly enough on that screen too, I would call `flushSync` once inside the callback. I would not call it for every message in the WebSocket handler. In this experiment, even with 4,000 commits, there were 121 screens.

## Rewriting the First onTrade

[Part 1](/en/2026/12/websocket-trade-order) started from a function that writes each received trade straight to the screen.

```js
function onTrade(trade) {
  setPrice(trade.close)
  setVolume(trade.cumulativeVolume)
}
```

After five parts, I would rewrite it like this. It assumes the server gives each stock's trades a sequence number (`seq`). The code gathers what I checked separately in each part, and I have not run it as a whole.

```js
let latest = {seq: 0}

function onTrade(trade) {
  // 체결 내역: 순번에 맞는 위치에 넣는다. 이미 받은 체결이면 여기서 끝낸다
  if (!insertTrade(trade)) return

  // 1분봉: 체결 시각이 속한 분에 더한다. 시가와 종가는 순번으로 정한다
  addToBar(trade)

  // 현재가: 순번이 가장 큰 체결만 남긴다
  if (trade.seq > latest.seq) latest = trade

  // 화면: 다음 프레임에 한 번만 바꾼다
  schedule()
}
```

`onTrade` no longer contains any code that changes the screen. It applies the trade to three places and schedules a `requestAnimationFrame`. `setView` is called once in that callback. There, the current price is set from `latest`, the candle from everything added so far, and the trade list takes up to 48 trades that have not been shown yet, as in [part 3](/en/2026/12/rendering-every-trade). If the server sends the current price separately, as I suggested in [part 4](/en/2026/12/websocket-trade-batching), `latest` is set from that message.

Suppose the trade that arrived about 526ms late in part 1 comes into this function. The first function put the current price and cumulative volume back to values that had already passed. The rewritten one leaves the current price alone, adds the quantity to the one-minute candle, and puts the trade in the list just before the next trade, which had arrived first. It is one and the same trade, but each of the three places has something different to do with it.

## Decide First What You Can Skip

When the screen was wrong or late in these five parts, the browser's drawing speed was not the only reason. The problems came from places that did not separate what can be skipped from what cannot. **When you build a screen that changes often over WebSocket, decide what you can skip before deciding how fast to draw.** Here are the results of the five parts gathered by that standard.

| Target                                                            | Can be skipped                          | Cannot be skipped                          | When the two were not separated                                       |
| ----------------------------------------------------------------- | --------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------- |
| Current price ([part 1](/en/2026/12/websocket-trade-order))       | Prices that have already passed         | The trade with the largest sequence number | A late trade puts the price back to one that has passed               |
| One-minute candle ([part 2](/en/2026/12/websocket-trade-candles)) | How the candle looks along the way      | Every trade in that minute                 | 511 of 970 differed from the source                                   |
| Trade list ([part 3](/en/2026/12/rendering-every-trade))          | Nothing. Adding several at once is fine | Every single trade                         | 2,544 of 8,000 trades never made it into the list                     |
| Server sending ([part 4](/en/2026/12/websocket-trade-batching))   | Current prices that changed in between  | Trades that go into the trade list         | Sending 50 at a time delayed the current price from 28.4ms to 261.5ms |
| React commits (part 5)                                            | A commit for every message              | One commit per frame                       | Even with 4,000 commits, there were 121 recorded screens              |

Once this is decided, what to do follows in order.

1. For each value on the screen, write down what can be skipped.
2. Ask the server for a sequence number per stock, so you can compare which trade is more recent.
3. Separate the code that applies trades from the code that changes the screen. Change the screen just once per frame.
4. Test each value separately. Even when the current price is right, the one-minute candle and the trade list can be wrong. The [series introduction](/en/series/trade-screen) lists what to compare each one with.
5. Measure speed after that. Measure from when a trade arrived at the server, not from when it reached the browser, so the time spent waiting on the server is not left out.

I think the same standard can be used for screens that do not show trades. A count of connected users only needs the last value, but a chat cannot miss a single message. Even if both arrive over WebSocket, what can be skipped is different. The only thing I checked directly in this series, though, is trades.

[^1]: [`react-dom@19.2.8` `cjs/react-dom-client.production.js` L12037-L12038](https://app.unpkg.com/react-dom@19.2.8/files/cjs/react-dom-client.production.js#L12037-L12038)

[^2]: [`react-dom@19.2.8` `cjs/react-dom-client.production.js` L4550-L4552](https://app.unpkg.com/react-dom@19.2.8/files/cjs/react-dom-client.production.js#L4550-L4552)
