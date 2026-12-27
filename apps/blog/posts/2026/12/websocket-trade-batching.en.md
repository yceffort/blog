---
title: 'I Sent Trades in Smaller Pieces, and <em>Even the Current Price</em> Got Later'
tags:
  - web-performance
  - browser
  - debugging
  - backend
  - networking
published: true
date: 2026-12-27 19:31:00
description: 'Sending 1,000 trades that arrived at once in groups of 25, at least 10ms apart, was slower than the browser could add them to the list. Sending 50 at a time narrowed the gap for the list, but the current price was still late. For trades that trickle in, I sent them once 20ms had passed or 48 had gathered, and compared the drop in messages with the added time.'
series: 'How a WebSocket Trade Reaches the Screen'
seriesOrder: 4
art:
  undraw: delivery-truck
---

If the browser adds only 48 trades (records of a completed deal) each time it draws the screen, it seemed better for the server, too, to send 1,000 trades a little at a time instead of all at once. So I sent them 25 at a time, at least 10ms apart. The last trade appeared in the recorded list 45.0ms after the server sent it. Sending all 1,000 at once had taken 361.7ms, so it looked about 8 times faster.

But some time is missing from that 45.0ms. The last trade had already waited 447ms on the server for its turn. Counted again from when it arrived at the server, sending in smaller pieces took 492.0ms. Far from being faster, it was 130.3ms later than sending all at once. In two more runs, sending in smaller pieces was later again.

Was I sending too few at a time? The server was sending more slowly than the browser adds to the list, so the browser ran short of trades to take. Sending 50 at a time narrowed the gap for the list to about one frame. **The current price was a different story.** In the first run, the price of No. 1,000 appeared in 28.4ms when everything was sent at once, but took 261.5ms when sent 50 at a time. The browser cannot know the price of No. 1,000 before the server sends it.

What about gathering trades that trickle in and sending them together? When I sent them once 20ms had passed since the first one or 48 had gathered, 8,000 messages dropped to 236-238. In exchange, the longest time from a trade arriving at the server to being applied to the DOM went from 41ms to 55ms.

So I would handle the current price and the trade list separately. For the current price, send only the last value at short intervals. For the trade list, gather briefly but leave none out. This experiment gave me no reason to split up trades that have already gathered on the server and delay them. Whether a sending interval is appropriate has to be judged by counting from when trades arrive at the server.

> I ran this on an Apple M5 with macOS, Node.js 24.20.0, a React 19.2.8 production build, and headless Chromium 156.0.8078.4 from Playwright 1.64.1. The screen is 448 × 522 CSS pixels with a device pixel ratio of 1. A local WebSocket server and the browser ran on the same machine, and prices and quantities were made up. I used Codex to write and run the experiment code. After extracting the [experiment files](/demos/rendering-every-trade/experiment.zip), running `python3 pipeline-report.py` shows the results per condition in the lines starting with `wire`, `burst`, `recovery`, `pacing`, and `coalesce`. For comparing how the server sends, I used `pacing`, which ran the four conditions together. For the experiment that gathered trades briefly, the total task time is `taskMs` in the per-run JSON under `runs-coalesce`, and the longest time until commit was calculated from `commits` and `born` in the same files. The times per trade number come out below the line starting with `500-0-queue-0`.

## Table of Contents

## Where Did the 1,000th Trade Wait 370ms?

The screen used in the experiment shows the trade list in 96 cells, four columns of 24 rows. Received trades go into an array in order, and each time a `requestAnimationFrame` callback runs, it takes up to 48 trades not yet shown. At 60 updates per second, that can add up to 2,880. Even when the list is behind, the current price changes to the price of the last trade received. This is the setup I built in [the previous post](/en/2026/12/rendering-every-trade) so as not to skip trades.

I used a recording to check when trades appeared on the screen. I marked each row's trade number as a color and read the colors from PNGs received through the Chrome DevTools Protocol (CDP). A recording can miss screens the browser composited, so I cannot conclude that a trade not found in the recording did not appear on the actual screen either.

In the previous post I sent 20 every 10ms, evenly. This time I kept 2,000 per second but sent 1,000 in a burst every 500ms, one at a time. Below are just a few trades from the first burst of the first run. The times in each row are counted from just before the server sent that trade. A commit is the step where React applies changes to the DOM.

|   No. | Just before entering the array, after parsing | State change requested on first entering the list | First commit | First found in the recording |
| ----: | --------------------------------------------: | ------------------------------------------------: | -----------: | ---------------------------: |
|     1 |                                           0ms |                                               0ms |          2ms |                      29.19ms |
|    48 |                                           3ms |                                              13ms |         16ms |                      45.86ms |
|   144 |                                           3ms |                                              46ms |         48ms |                      78.19ms |
|   200 |                                           2ms |                                              78ms |         80ms |                     110.52ms |
| 1,000 |                                           2ms |                                             337ms |        339ms |                     370.18ms |

No. 1,000 arrived in 2ms and then waited another 335ms to enter the list. In the second callback, the current price was already using the price of No. 1,000, but the list had only reached No. 55. In this section, parsing WebSocket messages faster in the browser would change nothing. **The code I wrote** to take 48 at a time was waiting for the next frame.

Even with all 1,000 already there, taking 48 at a time needs 21 updates. Even if the first update happens right now, there are 20 intervals until the last one, and at 60Hz that alone is about 333ms. In this run only 7 had arrived by the first callback, so one more was needed, and No. 1,000 was taken in the 22nd callback. Increasing the rows kept on the screen from 96 to 144 only made trades already shown stay longer. It could not take No. 1,000 any earlier.

I also compared how much it changes with the sending interval. While sending 8,000 over 4 seconds, I changed only how many were sent in a burst, and counted the trades found in the list within 100ms of being sent. 100ms is a value I set for the comparison. 'Replace with latest 96' puts only the 96 most recently received in the list at each update. p95 is the value at the rank that corresponds to 95% when only the trades found in the recording are lined up from the shortest time.

| Sending schedule  | Display method         | Found in the recording | Of those, within 100ms | p95 wait of trades found |
| ----------------- | ---------------------- | ---------------------: | ---------------------: | -----------------------: |
| 20 every 10ms     | In order, 48 at a time |                  8,000 |                  8,000 |              47.4-48.4ms |
| 200 every 100ms   | In order, 48 at a time |                  8,000 |            7,685-7,686 |              93.7-95.7ms |
| 1,000 every 500ms | In order, 48 at a time |            7,740-7,878 |            1,310-1,454 |            350.0-353.4ms |
| 1,000 every 500ms | Replace with latest 96 |            1,380-1,566 |            1,380-1,566 |              45.9-48.4ms |

When 1,000 are sent in a burst every 500ms, only 1,310-1,454 of the 8,000 were found within 100ms. The last row looks fastest because its p95 does not exceed 50ms, but in the first run only 1,380 trades were used to calculate that p95. The other 6,620 never entered the list, so they have no wait time either. If you compare only p95, the side that threw trades away comes out ahead.

Even when sending 200 every 100ms, a little over 310 trades went slightly past 100ms. These have to do with when React commits changes requested in a frame callback. I look at that in the next post, together with the synchronous update condition in the demo below.

<LiveDemo src="/demos/rendering-every-trade/deadline.en.html" title="Compares how many trades were found within a given time for the same 8,000, depending on the sending interval and the screen update method." height={510} />

## What If the Server Sends Them in Pieces?

If the browser can only take 48 at a time anyway, wouldn't it be better for the server to send them in matching pieces? This time, too, 1,000 arrive at the server every 500ms, eight times, for a total of 8,000. I compared different ways of sending out those 1,000.

Here it matters where you start counting time. If you decide to send 25 every 10ms, then even if the first 25 go out immediately, the 40th group, which contains No. 1,000, can only be sent after 390ms. If you count from just before sending, as in the table above, that 390ms disappears entirely. So I also recorded when the 1,000 arrived at the server.

I ran each method three times, and the table gives the minimum and maximum of the per-run results in milliseconds. When sending in pieces, I left at least 10ms between groups. The two list columns are p95 counted from just before sending and from arrival at the server, and the current price is the time from arrival at the server until No. 1,000, the last number of the first burst, first appears at the top of the screen. When sent one at a time right away, 7,683-7,742 were found in the recording, and with the other three methods all 8,000 were found.

| How it was sent          | Messages | Sending to list | Arrival to list | Arrival to current price |
| ------------------------ | -------: | --------------: | --------------: | -----------------------: |
| One at a time, at once   |    8,000 |   340.2 - 342.4 |   359.6 - 361.4 |              61.7 - 62.5 |
| 1,000 at a time, at once |        8 |   340.2 - 343.3 |   340.2 - 344.2 |              25.6 - 28.7 |
| 25 at a time, spaced     |      320 |     49.0 - 49.5 |   462.4 - 475.1 |            492.0 - 495.8 |
| 50 at a time, spaced     |      160 |   151.7 - 154.9 |   359.7 - 360.6 |            261.5 - 261.7 |

Counted from just before sending, sending 25 at a time is the fastest at 49.0-49.5ms. Counted from arrival at the server, it is the slowest at 462.4-475.1ms. The trades that used to wait in the browser now wait on the server, and that is all.

<LiveDemo src="/demos/rendering-every-trade/figures.en.html?view=server" title="Compares when No. 1,000 first appeared in the list in the first run of each of the four methods. Below each bar is the time the same number was reflected in the current price." height={550} />

In the first run with 25 at a time, No. 1,000 waited 447ms on the server and then appeared in the list in 45.0ms. That adds up to 492.0ms. In the first run that sent 1,000 right away as one array, it was 361.7ms. The 370.18ms from the previous section, when they were sent one at a time, differs both in how they were sent and in where the counting starts.

Sending in pieces was later because the browser ran short of trades to take. 25 every 10ms is 2,500 per second even if kept exactly, less than the 2,880 the browser can take. In fact, of the 208-210 updates excluding the first and last of each burst, 112-114 did not fill 48. When 1,000 were sent at once, it was 0 of 152 in all three runs.

With 50 at a time, you can send up to 5,000 per second on paper. The number of updates that did not fill 48 dropped to 7-8 of 159-160, and p95 for the list was about one frame longer than when sending 1,000 at once. If the first callback took 48 of the 50 and the second callback ran before the next 50 arrived, it could add only the remaining 2 and had to wait for the next frame.

The gap for the list narrowed this way, but the current price was still late. It took 215ms until No. 1,000 was sent, and its price appeared on the screen in 261.5ms. In the first run that sent everything right away, it was 28.4ms. The current price does not wait for the list's turn in the browser, but on the server it waits until every trade ahead of it has gone out.

That does not mean you should wait until 1,000 have gathered and then send. Here the 1,000 had already arrived. If you wait for the other 999 after the first one comes in, the first one gets later the more thinly traded the stock is.

## Briefly Gathering Trades That Trickle In

If you send each trade right away, won't there be too many messages? First I compared sending 20 trades due at the same time as 20 messages and as one array. With recording off and five runs each, `message` events dropped from 8,000 to 400, but there were 241 commits in both. The median total task time was 573.6ms and 551.9ms, not as large a difference as the drop in events. Even if you bundle messages, the work of checking each trade and putting it in the array remains.

To actually gather and send, trades that came first have to wait on the server. Here the current price and the trade list have to be handled differently. However many times the current price changes in a short time, you only need to send the last value. If you use the same method for the trade list, 39 of 40 trades received in 20ms cannot be shown. On [a screen that builds minute candles](/en/2026/12/websocket-trade-candles) from trades, too, highs and volume in the middle go missing. Even if you gather trades, you have to send all of them.

I made it send once 20ms had passed since the first one arrived or 48 had gathered. If you restart the timer each time the next trade comes in, it may never send while trading is active, so the time is counted from the earliest one. On the server, 40 trades arrived over 100ms and 360 over the next 100ms, and this was repeated 20 times to put in 8,000 over 4 seconds. 20ms and 48 are the only combination I tested.

| How it was sent        | WebSocket messages | Found in the recording | Server wait p95 | p95 from server arrival to list | Within 100ms of arrival |
| ---------------------- | -----------------: | ---------------------: | --------------: | ------------------------------: | ----------------------: |
| One at a time, at once |              8,000 |            7,694-7,952 |             0ms |                     68.8-71.6ms |             7,658-7,924 |
| 20ms or 48             |            236-238 |            7,856-7,928 |            17ms |                     82.6-86.2ms |             7,854-7,925 |

Messages dropped to less than a thirtieth, and the browser's total task time, compared with recording on, dropped from 416.5-423.3ms to 370.2-374.2ms. In exchange, the list was about 14ms later by p95. For the current price, I read the trade number shown in each recorded frame and took the time from when that trade arrived at the server until it was recorded. The p95 of this value went from 37.5-38.6ms to 50.8-51.6ms. Trades never shown as the current price are not included in this calculation.

It is hard to rank the two methods by the number found within 100ms in the table. In the three runs that sent right away and the first run that gathered, the last two recorded screens were 267.5-286.9ms apart. Only 2-36 trades were added to the list in between, so all of them were found, if late. The trades never found came from other sections. While two recorded screens were 50-100ms apart, the last number in the list grew by more than 96, and the earlier trades had already been pushed out of the list. In this experiment I did not trace compositing and capture separately, so I cannot tell whether the browser drew the screen in between. So I calculated again with commit times. In all six runs, all 8,000 were committed within 100ms of arrival, and the longest took 41ms when sent right away and 55ms when gathered.

## Keeping the Current Price from Waiting for the List

If I were to actually build this screen, **I would adjust the sending frequency on the server that sends quotes to the browser, too.** But before wrapping a single function that sends over WebSocket in `throttle`, I would first separate what that function sends.

For the current price, send only the last value that changed in between, once every 20ms. If you sent the first one right away, the last value that changed after it also has to be sent at the next sending time. Otherwise, when two trades come in back to back and trading then stops, the screen keeps showing the price from one trade ago. As [part 1](/en/2026/12/websocket-trade-order) showed, the last value is not the last one received but the value of the most recent trade when compared by sequence number.

For the trade list, gather briefly and send everything. If you limit the sending rate to absorb a burst or protect a slow connection, trades not yet sent remain on the server, and the current price has no need to wait until the end of them. If the latest trade confirmed so far is No. 1,000 and the trades to send this user are No. 1 through 25, you can separate them as follows. This example assumes that you can design the server and the screen together and that each stock has consecutive sequence numbers.

```js
const update = {
  quote: {asOf: 1000, price: 70100},
  trades: {from: 1, to: 25, rows: first25},
}
```

At the top of the screen, draw the current price as of No. 1,000. Below it, the list has trades up to No. 25, so the next trade to receive is No. 26. If you record that the trade list has also been received up to No. 1,000 because the current price has come that far, you will skip the 975 in between when you reconnect.

Attaching a new current price after data already written to the WebSocket cannot overtake that data. So for slow connections, I would limit the number of bytes waiting per connection and the wait of the oldest trade, starting before anything is sent. When that limit is exceeded, keep updating the current price, but tell the client where the trade list starts to have a gap, and let it query again starting right after the last sequence number received without a gap.

When you set a sending interval for the trade list, you also have to check that it does not become slower than the rate trades come in. Sending only 25 every 20ms is 1,250 per second. While 2,000 per second come in, 750 pile up on the server every second, and it does not help that the browser has room to draw 48 rows at a time.

All of these experiments ran on a single machine. I cannot tell how many connections a server can handle when many users watch the same stock, and the value of 20ms also has to be set again according to the number of connections and trading volume. I did not measure a setup that sends the current price and the trade list at different intervals either. Still, the standard for choosing an interval is the same. Look at **how many of the trades that arrived at the server were found on the screen within a set time**. If you record that No. 1,000 was visible in 45.0ms and leave out the 447ms it waited before that, you will conclude that the screen gets faster the more you delay sending. You cannot record users' screens in a real service, so I would log from server arrival to commit, and check the time after commit separately in experiments.
