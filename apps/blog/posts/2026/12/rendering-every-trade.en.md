---
title: 'I Received 8,000 Trades over WebSocket. Why Did Only 5,116 Show Up in the <em>Recording</em>?'
tags:
  - browser
  - web-performance
published: true
date: 2026-12-27 19:30:00
description: 'I stored all 8,000 trades received over WebSocket, but found only 5,116 of them in the screen recording. I counted how many trades can land in one frame using a sample of Apple trades on Nasdaq, and checked which trades drop out of the list when the browser freezes for 300ms and starts drawing again.'
series: 'How a WebSocket Trade Reaches the Screen'
seriesOrder: 3
art:
  undraw: note-list
---

I sent trades (records of a completed deal) over WebSocket at 2,000 per second for 4 seconds. The browser received all 8,000. The length of the array I put them in, the last number written on the screen, and the total volume were all correct. But when I recorded the screen from start to finish and looked for the numbers that appeared in the trade list, there were 5,116. Where did the other 2,884 go?

I had not written any code to throw trades away. Every received trade went into an array, and `requestAnimationFrame` changed the state just once to show the last 24 in the array, which is what fits on the screen. In [the previous post](/en/2026/12/websocket-trade-candles), too, I applied each trade as it arrived and drew the screen only once, and that produced correct one-minute candles.

But the trade list is different from the current price or a one-minute candle. Say a stock at 70,000 won trades 3 shares at 70,100 won, and then 2 shares at 70,000 won again. If the browser received both before drawing the next screen, the current price can stay at 70,000 won. The trade list has to grow by two rows.

Of the trades that disappeared, 2,544 never even made it into the list, because more than 24 arrived before the next screen was drawn. When I took the trades not yet shown in order, up to 48 at a time, and kept 96 on the screen, I found all 8,000 in the recording in all three runs. But a single trade stayed on the recorded screen for 48ms on average. You can display every trade without a gap, but it is hard for a person to read them. To let people check trades, they need to be able to pause the list and look up trades that have gone by.

2,000 per second is far more than the Samsung Electronics trades from November covered in [part 1](/en/2026/12/websocket-trade-order). For a recording like that one, drawing only the latest 24 is enough. In this post I checked whether the screen holds up even at moments when trades are unusually concentrated. Whether there are records of trades actually concentrated this much is also covered later.

> I ran this on an Apple M5 with macOS, Node.js 24.20.0, a React 19.2.8 production build, and headless Chromium 156.0.8078.4 from Playwright 1.64.1. The screen is 448 × 522 CSS pixels with a device pixel ratio of 1. The server and the browser ran on the same machine, and prices and quantities were made up. I used Codex to write and run the experiment code. The measurement code and per-run records are in the [experiment files](/demos/rendering-every-trade/experiment.zip). Chromium code is cited from the `156.0.8078.4` tag.

## Table of Contents

## 2,544 of the 2,884 Were Not Even in the DOM

A local server sent 20 trades every 10ms, each as a separate WebSocket message. Each message carried only a sequence number, a price, and a quantity, and the page checked that they were received in order with none missing. The implementation from the start of the post looks like this. I removed the measurement parts from the experiment code.

```js
const history = []
let pending = false

socket.onmessage = ({data}) => {
  history.push(JSON.parse(data))
  if (pending) return
  pending = true

  requestAnimationFrame(() => {
    pending = false
    setView({
      latest: history.at(-1),
      rows: history.slice(-24).reverse(),
    })
  })
}
```

I counted which trades appeared on the screen in two places. First, each time React applied changes to the DOM (a commit), I recorded which numbers were in the list. Then I attached a small mark to the left of each row that encodes the trade number as a color, and read those colors back into numbers from the PNGs received through [the screencast of the Chrome DevTools Protocol (CDP)](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast). For example, No. 1,000 is red 3 and green 232, and computing `3 * 256 + 232` gives 1,000. A trade seen on several screens was counted once.

In the first run, 5,456 trades were in a committed list at least once, and 5,116 of them were in the recording. The remaining 2,544 were never in the list. If the previous screen showed up to No. 100 and 40 trades come in before the next callback, `slice(-24)` takes No. 117 through 140. No. 101 through 116 are only in the array. The next callback also takes from the end of the array, so these 16 never get a chance to be on the screen.

[`requestAnimationFrame`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) schedules a callback to run before the next repaint. Even if you update the list 60 times per second and replace all 24 rows every time, that is 1,440 per second. If 2,000 per second keep coming, at least 560 per second cannot get into the list even if the callback is never late.

Then what if you change the state for each message as it arrives, instead of batching updates? Below are the minimum and maximum of 3 runs per condition.

| Input per second | When the state changed | Received in 4s |         DOM | Found in the recording |
| ---------------: | ---------------------- | -------------: | ----------: | ---------------------: |
|              800 | Every message          |          3,200 |       3,200 |                  3,008 |
|              800 | Every frame            |          3,200 |       3,200 |                  3,200 |
|            2,000 | Every message          |          8,000 |       8,000 |            5,102-5,136 |
|            2,000 | Every frame            |          8,000 | 5,455-5,464 |            5,069-5,116 |

At 2,000 per second, changing the state for every message puts all 8,000 into the DOM at least once. Yet the number of trades found in the recording barely increased. Only 24 fit on a screen, so even if the DOM changes more often, rows are overwritten by the next trades before they reach the screen. State changes were requested 8,000 times, but there were 1,312 to 1,534 commits. I cover this difference separately in the last post of the series.

## Were the Other 340 Drawn?

That leaves the 340 that were in the DOM but not found in the recording. Something is odd about the first row of the table above, too. 800 per second is 13.3 per frame on average, which easily fits in 24 rows, yet 192 were not found in the recording.

In both cases the missing numbers were clustered in one place. Recorded frames are usually about 16.7ms apart, but only in this section was there a gap of about 267ms. To tell whether the browser had stopped or only the recording was empty, I added screen compositing and capture records to the Chrome trace and ran each condition 3 more times. `Paint` is the step where the browser draws the screen, and a composited screen is the result finished for output to the display.

| Condition                     |         DOM | List just before `Paint` | Found in the recording | Composited screens | Of those, not captured |
| ----------------------------- | ----------: | -----------------------: | ---------------------: | -----------------: | ---------------------: |
| 800, every message            |       3,200 |                    3,200 |                  3,008 |                242 |                     15 |
| 2,000, every message          |       8,000 |              5,505-5,529 |            5,157-5,184 |                242 |                     15 |
| 2,000, latest 24              | 5,445-5,474 |              5,445-5,474 |            5,105-5,107 |                242 |                  15-16 |
| 2,000, in order, 24 at a time |       8,000 |                    8,000 |            7,616-7,640 |                336 |                  15-16 |

The browser kept compositing screens during the gap. At the step that decides whether to capture a composited screen for the screencast, it refused 15 times in a row, and each time `FpsRateLimited` was left in the trace.[^1] It is hard to see this as a refusal because the interval since the previous capture was too short.[^2] Chromium also has a rule for detecting animation. If the same region keeps changing, it times captures to that region and skips screens where only other regions changed. That judgment is lifted only once 250ms have passed since the region last changed.[^3] Skipping 15 screens at 60Hz puts the two screens left in the recording about 267ms apart, which also matches the length of the gap. The trace does not have the coordinates of the changed regions, so that this rule is the cause is an inference from the interval and the source code.

The first run has no compositing records, so I cannot confirm whether the 340 were actually drawn. In the three re-runs under the same conditions, every number that entered the DOM was also found in the list just before `Paint`. **You cannot conclude that the browser did not draw a trade just because it was not found in the recording.** The 2,544, on the other hand, were never put in the list, so they could not have appeared on the screen regardless of the recording method. What can be recovered by fixing the code is these 2,544. In the tables that follow, I also list the DOM and 'Found in the recording' separately.

## How Far Behind Does It Get If You Don't Skip?

I kept track of how far into the list I had taken. If I had taken up to No. 100 and trades up to No. 140 have arrived, I draw No. 101 through 124 first, and continue from No. 125 in the next callback. The current price does not have to use the price of No. 124 at this point. Even while the list is behind, the current price uses the price of No. 140, the last one received.

```js
let end = 0

function flush() {
  pending = false
  const size = history.length
  end = Math.min(size, end + capacity)

  setView({
    latest: history[size - 1],
    rows: history.slice(Math.max(0, end - capacity), end).reverse(),
  })
  if (end < size) schedule()
}

function schedule() {
  if (pending) return
  pending = true
  requestAnimationFrame(flush)
}
```

When a message arrives, it goes into the array as before, and then `schedule()` is called. The last line of `flush` is needed to draw the trades left in the queue to the end even after the last message has been received. Here `end` is the last number for which a state change was requested. It does not mean everything up to that number has appeared on the screen, so I counted the DOM and the recording separately.

| List handling 2,000 per second |         DOM | Found in the recording | From sending the last trade until it appears at the end of the list |
| ------------------------------ | ----------: | ---------------------: | ------------------------------------------------------------------: |
| Latest 24                      | 5,455-5,464 |            5,069-5,116 |                                                             37-39ms |
| In order, 24 at a time         |       8,000 |                  7,640 |                                                       1,588-1,589ms |
| Latest 48                      |       8,000 |            7,967-8,000 |                                                             36-38ms |
| In order, 48 at a time         |       8,000 |            7,843-8,000 |                                                         33.6-38.5ms |

Taking 24 at a time in order put all 8,000 in the DOM in all three runs, but the list fell further and further behind. Taking all 8,000 needs at least 334 updates, which is about 5.57 seconds at 60 per second. Input ended after 4 seconds, so the last trade comes out about 1.57 seconds late. That is close to the 1.59 seconds seen in the experiment. If trades had kept coming at the same rate after 4 seconds, the queue would have kept growing.

With two columns of 24 rows, you can add 48 at a time, or up to 2,880 per second at 60 updates per second. That is faster than they come in, so there is room to catch up on trades that have piled up. When trades came in evenly, even taking only the latest 48 put all 8,000 in the DOM. The difference between the two methods shows when the browser stops for a moment.

## How Does a List That Froze for 300ms Catch Up?

In [the experiment that moved a tab indicator](/en/2026/11/tab-indicator-transform-transition), rendering a list of 200 rows took 301ms. Other work can take just as long while trades are coming in. Once 1.5 seconds had passed after the first message, I blocked the page's main thread with a loop for 300ms. The server kept sending messages from a separate process. About 600 trades pile up in the meantime.

I compared two lists with 96 cells. One replaces the whole list with the latest 96 each time, and the other fetches up to 48 at a time starting after the last number it showed. Numbers cannot be read at real speed, so I made it step slowly through the recorded screens one at a time, from just before the freeze until it catches up. If it does not play, you can open the [MP4 file](/demos/rendering-every-trade/comparison.en.mp4) directly.

<LiveDemo src="/demos/rendering-every-trade/video.en.html" title="Steps through the recorded screens one at a time, from just before the 300ms freeze. The two bars below show the numbers the server has sent and the range of numbers shown in the list." aspectRatio="900 / 1010" minHeight={470} maxHeight={760} />

The list that switches to the latest 96 showed up to No. 3,003 right after it started moving again. The very next screen runs from No. 3,525 to No. 3,620. The **521 trades** in between could not be found in the DOM either. Even then, the current price and the first row of the list are both No. 3,620, so looking at this one screen alone, nothing seems to be missing.

The list that fetches in order went on from No. 3,016 after No. 3,015. In exchange, on the screen where the current price is at No. 3,620, the list has only reached No. 3,063. It is **557 trades** behind. It caught up with the current price only about 690ms after the main thread started moving again, and I found all 8,000 in the screens recorded to the end.

Separately from the video, I ran four kinds of list three times each. The three other than the latest 96 can be compared in [the page that steps through one frame at a time](/demos/rendering-every-trade/index.en.html).

| List                               |         DOM | Found in the recording | Largest gap between the list and the current price |
| ---------------------------------- | ----------: | ---------------------: | -------------------------------------------------: |
| Latest 48                          | 7,409-7,430 |            7,384-7,430 |                                                  0 |
| In order, 48 at a time             |       8,000 |            7,948-8,000 |                                            563-590 |
| Latest 96                          | 7,460-7,468 |            7,460-7,468 |                                                  0 |
| Keep 96, add in order 48 at a time |       8,000 |                  8,000 |                                            553-591 |

If you take only the latest trades, more than 500 never make it into the DOM even when the screen grows to 96 cells. In the last condition I set **how many to keep on the screen and how many to add at a time** separately. The part changed from the `flush` above is this.

```js
end = Math.min(size, end + 48)
setView({
  latest: history[size - 1],
  rows: history.slice(Math.max(0, end - 96), end).reverse(),
})
```

This way, while 48 come in at a time, each row stays through two consecutive updates. Even if the result of one update did not appear on the screen, there is one more chance to see that number on the next. If two screens in a row fail to appear, though, this method can miss it too.

<LiveDemo src="/demos/rendering-every-trade/figures.en.html?view=hold" title="Adds 48 at a time, three times. When the recording misses the second screen, change the number of rows kept on screen and see whether No. 49 through 96 can still be found." height={388} />

If you take 48 at a time from a backlog of 600, 13 times looks like enough. But new trades keep coming in the meantime. If you take 2,880 per second while 2,000 more arrive, the backlog shrinks by 880 per second. Catching up on 600 needs about 0.68 seconds. In the experiment, too, it took **708-727ms** for the list to catch up with the current price after the main thread started moving again.

I calculated how long a single trade waited from the time just before the server sent it to the recorded frame where its number first appeared. p95 is the 7,600th value when the 8,000 trades are sorted from the shortest wait.

| Keep 96, update 48 at a time | Found in the list | p95 until a trade first appears | Longest wait for one trade |
| ---------------------------- | ----------------: | ------------------------------: | -------------------------: |
| Main thread not blocked      |             8,000 |                     47.3-49.0ms |                49.0-50.6ms |
| Blocked for 300ms            |             8,000 |                   285.5-299.9ms |              345.5-359.9ms |

A list that takes only the latest 96 would show shorter waits. That is because the more than 500 trades that never appeared on the screen have no wait time and drop out of the calculation. So I look at how many trades were found before I look at the wait time.

I also checked the cost of rewriting 96 rows every time. Cycling through the 96 cells so that only the cells receiving new trades change brought the median script execution time, measured with recording off, down from 115.3ms to 96.7ms. But the total task times overlapped, at 598.2-680.6ms and 585.9-619.7ms respectively. With 3 runs each, I could not call that enough of a difference to justify complicating the screen, so this post keeps the simple code above.

## Do Trades Really Pile Up This Much?

In the Samsung Electronics trades from November 19 and 23 covered in [part 1](/en/2026/12/websocket-trade-order), there were 27 trades in the busiest second, 18 in the busiest 0.5 seconds, and 5 in the busiest sixtieth of a second. Even if the screen stops for 0.5 seconds and draws again, the trades that arrived in between all fit in 24 rows. When I replaced only the prices and quantities of the 208 trades from the 19th and sent them over a local WebSocket at their original intervals, drawing only the latest 24 per frame was also enough to find all 208. The sample is short, so I cannot tell what happens at the market open or on days when trading is concentrated.

So I looked for data with more trades. [The Apple (AAPL) sample published by LOBSTER](https://php.lobsterdata.com/info/DataSamples.php) has 34,990 trades from the regular Nasdaq session on June 21, 2012. The average over the day is about 1.5 per second. But take each trade as a starting point and look for the busiest windows, and it is a different story.

| Window length | Most trades in the window | Time of the first trade in it |
| ------------- | ------------------------: | ----------------------------- |
| 1 second      |                       172 | 15:33:57.127                  |
| 100ms         |                        93 | 15:33:57.637                  |
| 1/60 second   |                        48 | 15:30:48.390                  |
| 1ms           |                        44 | 15:19:49.900                  |

Of the 44 trades within 1ms, 43 had exactly the same timestamp. Even for a stock that averages 1.5 per second over the day, there were moments when 24 rows were not enough for the time it takes to draw the screen once.

<LiveDemo src="/demos/rendering-every-trade/figures.en.html?view=burst" title="Assumes that 44 trades picked from the Apple sample were all received before the next screen was drawn. The numbers were assigned only within this window. Change the display method to see where the first 20 go." height={376} />

If you split the whole day into sixtieths of a second and calculate taking only the latest 24 per frame, 95 to 150 trades never make it into the list, depending on where the splits fall. Taking the latest 48, it is 0. This was calculated from the times stamped at the exchange, so the intervals at which trades reach a browser through the network may differ.

I found a case where 2,000 per second goes on for several seconds in [the Bitcoin (BTC/USDT) spot trade files published by Binance](https://data.binance.vision/?prefix=data/spot/daily/trades/BTCUSDT/). I deliberately picked three days when the price moved a lot, so these cannot be taken as usual trade counts. Dates are in UTC.

| Date             | Trades in the day | Busiest second | Busiest 1/60 second | Seconds with 2,000 or more | Longest streak |
| ---------------- | ----------------: | -------------: | ------------------: | -------------------------: | -------------: |
| August 5, 2024   |         7,568,497 |          4,712 |               3,018 |                         22 |      2 seconds |
| December 5, 2024 |        12,012,364 |         11,088 |               6,694 |                        149 |     11 seconds |
| October 10, 2025 |        11,404,522 |         26,736 |              24,458 |                        501 |     25 seconds |

The busiest 4 seconds of August 5, 2024 had 8,017 trades. That is almost the same as the 8,000 sent over 4 seconds in this post. On October 10, 2025, 53,887 trades piled into 4 seconds, and 260 seconds went over 2,880 per second, the limit of the 48-at-a-time list calculated earlier. The method in this post cannot keep up with those trades in real time.

I did not find a record of 2,000 per second going on for several seconds for a single Korean stock. 2,000 per second is not a rate observed in Korean stocks but a condition that assumes a moment when trades are unusually concentrated.

> The aggregation code is `nasdaq.py` and `bitcoin.py` in the [experiment files](/demos/rendering-every-trade/experiment.zip). The original market data files are not included. If you download LOBSTER's Apple level-10 file and run `python3 nasdaq.py LOBSTER_SampleFile_AAPL_2012-06-21_10.zip`, or download Binance's files for the three dates into one folder and run `python3 bitcoin.py <folder>`, the scripts check that the files are the same and recompute the tables. The last two columns of the Bitcoin table, and the 4-second totals and the seconds over 2,880 below it, were counted by cutting at whole clock seconds.

## Could You Have Read Trade No. 4,000?

At first I thought this experiment would be over once I found all 8,000 in the recorded screens. But when I picked one trade and followed its number until it disappeared, I became curious about one more thing. If someone asked how many shares trade No. 4,000, which just went by, was for, could you find the answer on this screen?

You can look for it yourself in the demo below. Press start and it shows 2,000 trades over 1 second at actual speed, using the numbers and times read from the recording. After that, you can pause the same trades and look for it.

<LiveDemo src="/demos/rendering-every-trade/find.en.html" title="Find how many shares trade No. 4,000 was for. The first time you only watch, and the second time you can pause the list and go back to trades that have gone by." height={668} />

I looked for No. 4,000 in the recording where the main thread was not blocked and 48 at a time were added while keeping 96. The screen has four columns of 24 rows, and fills the first column from top to bottom before moving to the next.

| After first appearing | Position of No. 4,000 in the list |
| --------------------: | --------------------------------- |
|                   0ms | First column, 1st row             |
|                16.7ms | Second column, 17th row           |
|                33.3ms | Third column, 13th row            |
|                50.0ms | Gone from the list                |

No. 4,000 appeared on three screens, in a different position each time. Other trades are similar. Leaving out the 96 that remained on the last screen, the other 7,904 stayed on the screen for **48.0ms** on average. If 2,000 per second come into 96 cells, each trade gets `96 / 2000` seconds, so this matches the calculation too. A 120Hz display does not make this time any longer.

To keep a trade in the same cell for at least 0.5 seconds, 2,000 per second needs 1,000 cells. I picked 0.5 seconds arbitrarily to show the difference, and I did not check how long it takes a person to read a price and a quantity. Still, it is clear that this is not a problem you can solve by drawing the screen faster.

So I would design showing every trade once and letting the user check trades as two separate things. For someone who wants to check trades, let them pause the list and look through the rows before and after. New trades are still received while it is paused, and the screen shows the range of numbers being viewed and how many have come in since the pause. Pressing 'Back to live' jumps to the current trade instead of quickly replaying the backlog. The second stage of the demo above works this way. [The W3C's explanation of auto-updating content](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) also uses stock quotes as an example, and describes jumping to the latest point when resuming so that past values are not mistaken for current ones.

How to draw a list that is not paused depends on how many new trades come in while the screen is drawn once. If that does not exceed the number of rows that fit on a screen, as with Samsung Electronics in November, drawing only the latest 24 is enough. If more come in and all of them must be shown, remember how far you have shown and take them in order. If they keep coming faster than you can take them, you cannot show everything and stay at the present, so you have to show only the latest trades and tell the user how many were skipped.

Either way, if the list is behind the current price, you have to show by how many trades. In this experiment input ended at 8,000, so I kept every received trade in memory, but a real service has to limit how many it keeps in memory and read older trades from the server again. If I built this screen again, I would start with pausing the list and looking up past trades, before how many trades per second it can draw.

In this post I sent 20 every 10ms, evenly. Even at the same 2,000 per second, the time the list lags behind changes when they arrive all at once. Then couldn't the server just send them in smaller pieces? In the next post I change the server's sending interval.

[^1]: [Chromium `156.0.8078.4` `components/viz/service/frame_sinks/video_capture/frame_sink_video_capturer_impl.cc` L829-L842](https://github.com/chromium/chromium/blob/156.0.8078.4/components/viz/service/frame_sinks/video_capture/frame_sink_video_capturer_impl.cc#L829-L842)

[^2]: The check on the interval passes when the value is 10,000μs or more. In three separate runs, counting only the capture requests that came in when the screen was composited (`compositor`), the value just before was 15,000μs in all 45 refusals. [Chromium `156.0.8078.4` `content/browser/devtools/devtools_video_consumer.cc` L24](https://github.com/chromium/chromium/blob/156.0.8078.4/content/browser/devtools/devtools_video_consumer.cc#L24), [Chromium `156.0.8078.4` `media/capture/content/video_capture_oracle.cc` L161-L176](https://github.com/chromium/chromium/blob/156.0.8078.4/media/capture/content/video_capture_oracle.cc#L161-L176), [Chromium `156.0.8078.4` `media/capture/content/smooth_event_sampler.cc` L20-L52](https://github.com/chromium/chromium/blob/156.0.8078.4/media/capture/content/smooth_event_sampler.cc#L20-L52)

[^3]: It is judged to be an animation when the same rectangle keeps changing for 1 second or longer, accounts for more than two thirds of the total changed area, and has an average period of a twelfth of a second or less. [Chromium `156.0.8078.4` `media/capture/content/animated_content_sampler.cc` L27-L38](https://github.com/chromium/chromium/blob/156.0.8078.4/media/capture/content/animated_content_sampler.cc#L27-L38), [L52](https://github.com/chromium/chromium/blob/156.0.8078.4/media/capture/content/animated_content_sampler.cc#L52), [L79](https://github.com/chromium/chromium/blob/156.0.8078.4/media/capture/content/animated_content_sampler.cc#L79), [L98-L104](https://github.com/chromium/chromium/blob/156.0.8078.4/media/capture/content/animated_content_sampler.cc#L98-L104), [L201-L252](https://github.com/chromium/chromium/blob/156.0.8078.4/media/capture/content/animated_content_sampler.cc#L201-L252)
