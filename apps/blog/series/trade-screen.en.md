---
name: 'How a WebSocket Trade Reaches the Screen'
title: 'How a WebSocket Trade <em>Reaches the Screen</em>'
description: 'Notes on how to show trades received over WebSocket in the browser. I check whether the last trade received can be used as the current price and whether the one-minute candle is right when the current price is, compare ways to show 2,000 trades per second without skipping any, and measure when trades appear on screen depending on the server sending interval and when React commits'
art:
  undraw: finance
---

When the conditions of a buy order and a sell order match and a deal is struck, it is called a trade. On a stock page, a single trade is used in three places. The current price only has to match the most recent value. A one-minute candle has to reflect every trade in that minute, but does not have to show them one by one. The trade list has to show every single trade without a gap. The WebSocket messages are the same, but what needs checking is different for each.

[Building a Stock Trade WebSocket Server](/en/series/websocket-trade-server) covered how a single trade gets from the server to the browser. This time I look at how to show trades in the browser, and how the server should send them to suit that screen. I experimented with records of trades received without logging in on a brokerage's web screen, and with fictional trades made on a local server. These posts do not explain how that brokerage's actual screen is implemented. I did not refer to any company's private source code, and the series has nothing to do with the code or systems of the company I work for.

One question runs through all five parts. How can you check that trades received over WebSocket were properly reflected on the screen? The order received can differ from the order traded, and the high of a one-minute candle can be wrong even when the current price is right. Even when the one-minute candle is right, some trades may never have appeared in the trade list. Even for a trade React committed, you cannot tell whether the browser drew it. And even if you find its number on a recorded screen, whether a person could have read that row is another matter.

The short answer is to **decide what you can skip before deciding how fast to draw.** The current price can skip prices that have already passed, but the one-minute candle and the trade list cannot miss any trades. So receiving every trade does not tell you whether the screen is right. The current price has to be compared with the most recent trade, and a one-minute candle with every trade in that minute. For the trade list, you have to count how many of the trades that arrived at the server appeared on the screen within a set time. Because each has a different standard to meet, each is handled differently. If I were to build this screen, I would do it like this.

| Target            | What has to be right               | How to build it                                                                                                                                                             | Covered in                                                                                  |
| ----------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Current price     | The price of the most recent trade | Apply only trades with a larger sequence number. The server sends only the last value at short intervals.                                                                   | [Part 1](/en/2026/12/websocket-trade-order), [Part 4](/en/2026/12/websocket-trade-batching) |
| One-minute candle | Every trade in that minute         | Aggregate each trade as it arrives, and use the trade time to decide which minute it goes into.                                                                             | [Part 2](/en/2026/12/websocket-trade-candles)                                               |
| Trade list        | Every single trade                 | The server gathers briefly and sends everything, and the browser takes the trades not yet shown in order. Let the user pause the list and look up trades that have gone by. | [Part 3](/en/2026/12/rendering-every-trade), [Part 4](/en/2026/12/websocket-trade-batching) |

The only thing to combine is updating the screen. Apply each trade as it arrives, but change the screen just once per frame in `requestAnimationFrame`. [Part 2](/en/2026/12/websocket-trade-candles) and [Part 5](/en/2026/12/react-websocket-commit-count) show why. I tested each method separately, and did not measure this setup as a whole.

Part 1 checks whether the last trade received is the most recent one. It finds moments in market-hours recordings when cumulative volume goes down, and looks at how to handle out-of-order trades in the current price and in the trade list.

Part 2 builds one-minute candles from the received trades. It finds cases where the current price is right but the high and volume are wrong, and separates when trades are aggregated from when the screen is drawn.

Part 3 sends 2,000 trades per second and counts the ones that never appeared in the list. It changes how many rows are added at a time and how many stay on screen, and pauses the list to look up trades that have gone by.

Part 4 changes how the server bundles trades and how often it sends them. It counts time both from sending and from arrival at the server to check when the current price and the list change, and counts how many trades were found in the list within 100ms.

Part 5 runs a separate experiment to find out why there were fewer commits than state change requests in part 3. It uses React's code and a Chrome trace to see why 4,000 state change requests led to only 602 commits, and why state changed inside `requestAnimationFrame` appears one frame late.
