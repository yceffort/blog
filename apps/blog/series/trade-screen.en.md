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

Part 1 checks whether the last trade received is the most recent one. It finds moments in market-hours recordings when cumulative volume goes down, and looks at how to handle out-of-order trades in the current price and in the trade list.

Part 2 builds one-minute candles from the received trades. It finds cases where the current price is right but the high and volume are wrong, and separates when trades are aggregated from when the screen is drawn.

Part 3 sends 2,000 trades per second and counts the ones that never appeared in the list. It changes how many rows are added at a time and how many stay on screen, and pauses the list to look up trades that have gone by.

Part 4 changes how the server bundles trades and how often it sends them. It counts time both from sending and from arrival at the server to check when the current price and the list change, and counts how many trades were found in the list within 100ms.

Part 5 runs a separate experiment to find out why there were fewer commits than state change requests in part 3. It uses React's code and a Chrome trace to see why 4,000 state change requests led to only 602 commits, and why state changed inside `requestAnimationFrame` appears one frame late.
