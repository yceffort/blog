---
title: 'Is the Last Trade You Receive over WebSocket the <em>Most Recent Trade</em>?'
tags:
  - debugging
  - networking
  - finance
  - algorithm
published: true
date: 2026-12-27 19:28:00
description: 'Going through Samsung Electronics trades in the order they arrived over WebSocket, I found a moment where cumulative volume went down. The trade that ranks 8th by cumulative volume arrived about 526ms after the 9th. I checked the order against Chrome network logs to rule out a recording error, and looked at how far a browser can put trades back in order.'
series: 'How a WebSocket Trade Reaches the Screen'
seriesOrder: 1
art:
  undraw: wait-in-line
---

A stock's cumulative volume is the sum of all shares traded that day. As long as trading continues, it should only go up. But when I went through 208 Samsung Electronics trades (records of a completed deal) received during market hours on a brokerage's web screen, in the order they arrived, the cumulative volume went down at the 10th one.

I imagined the simplest code that puts received values straight on the screen. It is not taken from that brokerage's code. If the server sends one WebSocket message per trade, the screen is updated with the trade price (`close`) and the day's cumulative volume (`cumulativeVolume`) inside it.

```js
function onTrade(trade) {
  setPrice(trade.close)
  setVolume(trade.cumulativeVolume)
}
```

When I rearranged the 208 trades from the smallest cumulative volume up, the trade received 10th moved up to 8th. It had arrived about 526ms later than the trade that comes right after it by cumulative volume. This happened even though WebSocket delivers messages in the order they were sent. With this code, the values would be rolled back at that moment to a price and volume that had already passed. In this case the next trade came about 14ms later, so the screen may have been correct again before it was even painted. But on a thinly traded stock, the old price would stay as the current price until the next trade arrived.

So you should not use the last trade you received as the current price as is. If the server assigns a sequence number to trades per stock, you can use only trades with a larger number for the current price and put late trades only in the trade list. The messages I received had no such number. Instead, I lined them up by cumulative volume, and the quantities matched in all three recordings. Even so, there was no way to detect the case where the last trade never arrives at all.

> The market-hours recordings were made twice on November 19, 2026 and once on the 23rd. On the 19th I received 208 trades over about 23 seconds with one tab, and 247 trades over about 34 seconds with two tabs open. On the 23rd I received 239 trades over about 23 seconds. When the text just says the recording from the 19th, it means the one with 208 trades. I recorded the messages the browser received with the Chrome DevTools Protocol (CDP) on a public web screen without logging in. I observed only the messages the browser received, and did not check how the brokerage's actual screen handles late trades. This is not an API spec the brokerage guarantees to outside developers either.
>
> I did not refer to any company's private source code for this series, and it has nothing to do with the code or systems of the company I work for. How a trade gets from the server to the browser is covered in [The Path a Single Trade Takes to Reach the Browser](/en/2026/11/websocket-trade-server-path-and-os-basics).
>
> The experiment that replayed the order and intervals of the recording from the 23rd over a local WebSocket was run three times on an Apple M5 with Node.js 24.20.0, a React 19.2.8 production build, and headless Chromium 156.0.8078.4 from Playwright 1.64.1. I ran the experiments with Codex. After extracting the [experiment files](/demos/rendering-every-trade/experiment.zip), running `python3 policies.py` recomputes the results of replaying the out-of-order sections and removing trades one at a time, and running `python3 stitch-report.py` recomputes the results of the local replay. The originals, which contain connection details and real trade prices and quantities, are left out.

## Table of Contents

## Cumulative Volume Went Down at the 10th Trade

The body of a trade message received on November 19 looks like this when trimmed down. The values are changed for the explanation. The 13 keys in the body of an actual domestic trade are listed in [the fields of the trade frame](/en/2026/11/websocket-trade-server-securities-basics).

```json
{
  "code": "A005930",
  "dt": "2026-11-19T04:55:12Z",
  "close": 70000,
  "volume": 3,
  "tradeType": "BUY",
  "cumulativeVolume": 103
}
```

A request that registers with the server to receive trades for a particular stock is called a subscription. This screen subscribes to Samsung Electronics trades twice on the same connection, so 207 of the 208 trades arrived once per subscription. Here I look only at the 208 received through one of those subscriptions. If volume keeps accumulating over the same scope and trades arrive in order with none missing, the following must hold between any two neighboring trades.

```js
current.cumulativeVolume - previous.cumulativeVolume === current.volume
```

It failed for 3 of the 207 neighboring pairs. Zooming in on that section gives the table below. The third column is a number I assigned after receiving all 208 trades and sorting them from the smallest cumulative volume. It is not a value in the message. The time the first trade was received is set to 0ms.

| Order received | Time received | Rank by cumulative volume |
| -------------: | ------------: | ------------------------: |
|              7 |     714.746ms |                         7 |
|              8 |     921.217ms |                         9 |
|              9 |   1,446.449ms |                        10 |
|             10 |   1,446.900ms |                         8 |
|             11 |   1,460.758ms |                        11 |

The trade that should have been 8th arrived 525.683ms after the 9th. It is only 0.451ms away from the message received just before it. Once I put them back in cumulative volume order, the equation held for all 207 pairs.

On the 23rd, too, cumulative volume went down once among 239 trades. The trade that should have been 112th arrived 118th. This time it had the same price as the trade right before it, and the trade times were in the same second. Watching only the price on the screen, I would have missed it. In this recording as well, the equation held for all 238 neighboring pairs once they were in cumulative volume order.

I also wrote, in [the post about the server side](/en/2026/11/websocket-trade-server-path-and-os-basics), that a client needs only the last frame. That is true in the sense that a single message carries both the price and the cumulative volume, so there is no need to combine it with earlier messages. But having every value you need in a message does not make it the most recent trade.

## Was It Really Out of Order?

A drop in cumulative volume does not immediately mean the order changed. The same trade may have been received twice, trades from two exchanges may have been mixed, or the order may have changed while recording. I checked these one by one.

### Was the Same Trade Received Twice?

This screen uses a messaging protocol called STOMP on top of WebSocket. A header precedes the trade body, and it contains `subscription`, which tells which subscription the message came through, and `message-id`, which identifies the message. On the 19th I received 415 Samsung Electronics trade messages in total. There were two subscriptions with exactly the same path, numbered `0` and `11`, with 208 messages through `0` and 207 through `11`. Every one of the 207 messages received through `11` had a counterpart in `0` whose body was identical to the letter. No message arrived late through a subscription that had already been cancelled. So I kept only subscription `0`, which stayed alive from start to finish. This recording alone does not tell why the subscription was split in two.

What if you merge trades with the same content instead of choosing a subscription? When I merged trades whose time, price, quantity, and buy or sell side were all the same, the 208 trades received through subscription `0` shrank to 160. The 239 from the 23rd became 186. The trade time only comes down to the second, and several trades can happen at the same price and quantity within the same second. If I had to use the same trades in two parts of the screen, I would manage the subscription in one place and share the received trades, rather than merge them after receiving.

The `message-id` in the header could not be used to check order or gaps either. The number at the end of this value increased from 1 with no missing numbers, but it is shared by the whole connection. Among the 207 consecutive pairs received through subscription `0`, the number never differed by exactly 1. Messages from other subscriptions had used the numbers in between.

### Was It Because Trades from Two Exchanges Were Mixed?

Domestic stocks can be traded on Korea Exchange (KRX) and on Nextrade (NXT), an alternative trading system, and trades from both markets come through this subscription. If the order is right within each market and only flips when trades from different markets mix, then the places where cumulative volume drops should disappear when only one market is kept.

| Recording           | Arrival order by cumulative volume rank         | Late trade | Later-ranked trades that came before it |
| ------------------- | ----------------------------------------------- | ---------- | --------------------------------------- |
| 19th                | 7, 9, 10, **8**, 11                             | KRX        | 2 KRX                                   |
| 23rd                | 111, 113, 114, 115, 116, 117, 118, **112**, 119 | KRX        | 5 KRX, 1 NXT                            |
| 19th, with two tabs | 105, 107, **106**, 108                          | KRX        | 1 KRX                                   |

In all three recordings, one drop remained even when only Korea Exchange trades were kept. The explanation that only trades from different markets swap places does not fit.

### Did the Order Change While Recording?

I compared it with another subscription that received the same stock on the same connection. Laying out the trades common to both subscriptions in the order received, the order was the same in all three recordings.

On the 23rd I had also saved Chrome's network log (NetLog). It has no message bodies, only the lengths of the compressed messages. On this connection, the content of earlier messages affects how the next message is compressed. So I recompressed the messages in the order received through CDP and compared the lengths, and all 1,526 matched. Swapping only the 117th and 118th messages of subscription `0`, the ones in question, changed the length of 6 messages. It is reasonable to say that the browser's network layer saw the same order as CDP.

This is as far as I can verify. The order in which messages reached the browser differed from the order in which volume accumulated. This recording cannot tell at which stage in the server the order changed, or which order the exchange originally assigned. The 525.683ms is also only the difference between the times two messages were received, not the time it took to get from the exchange to the browser.

<LiveDemo src="/demos/rendering-every-trade/order.en.html" title="Three spots where cumulative volume went backwards. You can receive the next trade, or leave out the late one, and see how far the sequence joins up." height={488} />

## Leave the Current Price Alone and Add It Only to the List

Suppose the following three trades arrive at a screen that has shown cumulative volume up to 100 shares. The values are made up for the explanation.

| Order received |      Price | This quantity | Cumulative volume |
| -------------: | ---------: | ------------: | ----------------: |
|              1 | 70,100 won |      3 shares |        105 shares |
|              2 | 70,200 won |      4 shares |        109 shares |
|              3 | 70,000 won |      2 shares |        102 shares |

If the whole screen is overwritten with the last message received, the current price goes back to 70,000 won and the cumulative volume to 102 shares. On the other hand, if you discard the message with 102 because you have already seen 109, one row for a 2-share trade is gone from the trade list forever. Even if it is not used for the current price, it has to go into the list.

If the server gives a sequence number `seq` that runs without gaps per trading day and stock, I would change the first `onTrade` as follows.

```js
let lastSeq = 0

function onTrade(trade) {
  insertTrade(trade) // 체결 내역에서 순번에 맞는 위치에 한 번만 넣는다

  if (trade.seq <= lastSeq) return
  lastSeq = trade.seq
  setPrice(trade.close)
  setVolume(trade.cumulativeVolume)
}
```

A late trade goes only into the trade list and does not roll back the current price. When sequence numbers are missing, you also know exactly which ones, so you can ask the server again for just that range.

## How Far Can You Get Without a Sequence Number?

The messages I received had no `seq`. Sorting by the trade time `dt` might seem to work, but in the recording from the 19th there were still 3 places where the equation failed. The 8th and 9th had trade times in the same second. The 10th was in the next second, so `9, 10, 8` becomes `9, 8, 10` in time order, and the 8th and 9th stay swapped. In the other two recordings the trade time never went backwards in the first place, so sorting changes nothing.

How far can cumulative volume be trusted? Besides Samsung Electronics, I picked every stock traded in won and sorted each of the 36 subscriptions across the three recordings by cumulative volume. When the same trade came through several subscriptions, I counted it separately for each. In all 2,814 neighboring pairs, the difference in cumulative volume equaled the quantity of the trade. When I also checked whether the difference in cumulative traded value matched `price × quantity`, 5 pairs differed, and I could not find the reason in this data. At least in these recordings, it could be used to put quantities in order.

But this is the result of sorting after everything has been received. While drawing the screen, there is no way to know that 102 will come after 105. Can you tell, while still receiving, how far the sequence has continued without a gap?

You can, by turning each trade into a range. If the quantity of this trade is `q` and the cumulative volume right after it is `v`, then right before it was `v - q` shares. The three trades above are 102 to 105, 105 to 109, and 100 to 102.

<LiveDemo src="/demos/websocket-trade-order/index.en.html" title="If you hold on to the two trades received first, they join up from 100 to 109 when the third arrives." height={330} />

If you know the sequence is continuous up to 100, you set the first two aside. When the third one, starting at 100, comes in, you move to 102, and then join the two you set aside to reach 105 and 109. Using the start of the range as a `Map` key, you can find the next trade without sorting.

```js
function createReader(initialVolume, append) {
  let cursor = initialVolume
  const pending = new Map()

  return function accept(trade) {
    const end = trade.cumulativeVolume
    const start = end - trade.volume
    if (end <= cursor) return
    if (start < cursor || end <= start) throw new Error('겹치는 구간')
    if (pending.has(start)) {
      if (pending.get(start).cumulativeVolume !== end) {
        throw new Error('같은 시작점에서 다른 끝점')
      }
      return
    }
    pending.set(start, trade)
    while (pending.has(cursor)) {
      const next = pending.get(cursor)
      pending.delete(cursor)
      cursor = next.cumulativeVolume
      append(next)
    }
  }
}
```

This code does not replace the `onTrade` above. The `seq` comparison in `onTrade` keeps the current price from going backwards, while `createReader` tells you how far the trade list has continued without a gap. To protect the current price without a sequence number, compare against the largest cumulative volume seen so far instead of `lastSeq`.

Either way, cumulative volume has to keep growing over the same scope. The code above assumes that quantities are positive, that there are no corrections, and that ranges do not overlap. In a real service, you first need to ask whoever provides the data when cumulative volume is reset, how it changes when a correction arrives, and which exchanges' trades are included in the sum. Without confirming that, it is hard to justify code that ignores a trade because its cumulative volume is smaller.

## Wait for the Gap, or Show the Trade First?

If you wait until the earlier range is filled before adding a trade to the list, the order is always right. In exchange, trades that came first are shown that much later. Assuming the cumulative volume right before the first trade of subscription `0` is known, I fed in the three recordings at the intervals they were received. For the calculation I used `policies.py`, which ports the same rules as `createReader` to Python.

| Market-hours recording | Trades that waited | Longest wait for one trade |
| ---------------------- | -----------------: | -------------------------: |
| 19th                   |            2 / 208 |                  525.683ms |
| 23rd                   |            6 / 239 |                  495.035ms |
| 19th, with two tabs    |            1 / 247 |                    0.675ms |

Only a few trades waited, but on the 19th and 23rd the list stops for around 0.5 seconds. If you had decided to query the server again after 500ms, on the 19th a request would go out for a trade that would have arrived had you waited, and on the 23rd it would not, by a margin of 4.965ms. At 550ms there would be no request in any of the three. I have seen the order change only three times, so I cannot say 550ms is right. I first checked what the user would see while waiting.

On the 23rd, No. 111 was followed by No. 113 through 118, and then came No. 112. I sent 239 trades over a local WebSocket in the same order and at the same intervals as this recording, and placed three lists side by side. Prices and quantities were newly made up, and I added up those quantities in rank order to make a fictional cumulative volume. One list stacks trades in the order received, and one shows only trades whose earlier ranges are all filled. The last one also shows trades that came early, in cumulative volume order, but marks rows behind a gap as waiting. I attached a mark to each row that encodes its number as a color, and read the colors from the recorded screen to see when each number appeared.

The table below takes the first run, sets the time No. 113 was sent to 0, and copies only the top few rows of each list. An asterisk is the waiting mark.

|  Elapsed | In the order received             | Shown after the sequence joins    | Shown first, position fixed later |
| -------: | --------------------------------- | --------------------------------- | --------------------------------- |
|  62.32ms | `114 113 111`                     | `111`                             | `114* 113* 111`                   |
| 228.98ms | `115 114 113 111`                 | `111`                             | `115* 114* 113* 111`              |
| 362.31ms | `117 116 115 114 113 111`         | `111`                             | `117* 116* 115* 114* 113* 111`    |
| 528.97ms | `112 118 117 116 115 114 113 111` | `118 117 116 115 114 113 112 111` | `118 117 116 115 114 113 112 111` |

In the list stacked in the order received, No. 112, which arrived last, goes to the very top. The list that waits until the sequence joins sits at No. 111 and then seven rows change at once. In the list that shows trades first, one row slips in late between No. 113 and No. 111.

Until No. 113 was first visible, the waiting list took 515.3 to 529.0ms across the three runs, and the list that shows trades first took 49.8 to 65.3ms. In the first run, No. 113 could be seen 466.65ms earlier. So I would show early trades right away and also show that there is a gap before them.

Cumulative volume cannot tell you how many trades will fill the gap, though. With the made-up quantities, the missing volume between No. 111 and No. 113 is 3 shares. Whether one 3-share trade is late, or two trades of 1 and 2 shares are late, is unknown until they arrive. If the server gives sequence numbers, you can at least know how many are missing.

## What If the Last Trade Never Arrives?

So far I have dealt only with trades that do arrive eventually, even if late. Can you also detect a trade that never comes? From the three recordings, I removed or repeated one trade at a time and fed the result back into the same code.

| Change                   | Runs | What I found                                        |
| ------------------------ | ---: | --------------------------------------------------- |
| Remove one in the middle |  688 | Every run joined only up to just before the gap     |
| Repeat the same message  |  694 | Every run joined each trade once, in original order |
| Remove the last one      |    3 | Every run ended with nothing waiting                |

A trade missing in the middle was detected all 688 times. A missing last trade was never detected. You learn that something before a trade is missing only when that next trade arrives, and nothing comes after the last one. It is the same even with `seq`. Either the server has to announce the last sequence number periodically, or the screen has to query the current state again.

The same problem appears when a connection drops and comes back. If you query the current price first and then subscribe, trades in between may be received through neither. So you subscribe first, then query. In that case you need to be able to tell whether the trades received during the query are already included in its result. If I could design the server and the screen together, I would do it like this.

| Step | What passes between server and screen                 | What the screen does                                                          |
| ---- | ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1    | Response that a new subscription has started          | Starts storing, separately from the temporary records of the old connection   |
| 2    | Trades 41, 42, 43 arrive while querying current state | Holds on to all three for now                                                 |
| 3    | The query response includes 'applied up to 42'        | Replaces the current price with the response value and applies only 43 on top |
| 4    | Trade 45 arrives next                                 | Asks whether it can receive again from 44                                     |

This works only if the query response and the trades use per-stock sequence numbers assigned on the same basis. A connection number that changes on every reconnect cannot compare 42 with 43. And receiving a current price that reflects trades up to 42 does not mean rows 41 and 42 of the trade list have been filled. Rows missing from the list have to be queried separately.

The first `onTrade` used the last received trade as the current price as is. Now it compares sequence numbers and changes the current price only for a more recent trade, puts late trades into the list, and marks gaps as gaps. If I could build the server too, I would ask for per-stock sequence numbers first. It is true that cumulative volume did that job in these recordings, but only whoever provides the data can say whether it will keep doing so.

The current price needs just one value, the most recent among many trades. Of the 208 trades on the 19th, 57 were followed by another trade less than a sixtieth of a second after the previous one. If you keep only the last value and throw away the rest, what happens to a one-minute candle built from the same trades? In the next post, I look at a case where the current price is right but the upper wick of the one-minute candle disappears.
