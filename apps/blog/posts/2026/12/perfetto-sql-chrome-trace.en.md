---
title: 'Analyzing Chrome performance traces with <em>SQL</em>'
tags:
  - web-performance
  - browser
  - debugging
published: true
date: 2026-12-31 00:52:00
description: 'Reading scrollY triggered layout before I even scrolled. Did it delay the first paint? I use Perfetto SQL to investigate 20 traces from my blog and Naver, then check a query written by AI.'
art:
  undraw: visual-data
  layout: gridChart
  hue: warm
  tone: light
---

I opened [my previous post](/en/2026/12/react-websocket-commit-count) and did nothing. Yet the Chrome trace showed the table of contents reading the scroll position and triggering layout.

Why would that code run before I scrolled? A look at the source cleared that up. The table of contents calculates scroll progress once when it mounts. Would the page show up sooner if I took that call out?

In the first recording, the code requested layout 16.778ms after First Contentful Paint (FCP), the point when the first content appeared on screen.[^1] I nearly ruled it out right there. But I opened the same post five times, and in one recording FCP landed before layout finished.

How much of that last layout should I count? I opened the Chrome trace in [Perfetto](https://perfetto.dev/) and tried answering that question with SQL.

## Table of Contents

## When to switch from the Performance panel to SQL

Say you spot a long task in the [Chrome DevTools Performance panel](https://developer.chrome.com/docs/devtools/performance/reference). To find out which functions took the most time, drag across the interval and open Bottom-up. So far, there's little reason to write SQL.

Did the page take longer to appear every time that function ran? Now you have to find the same function in another recording and compare its start time with FCP. If it ran several times, you need to check each call. You also need to keep track of the recordings where it never ran.

**When you open a second file in the Performance panel and start repeating what you did in the first, give SQL a try.** Even one file can be enough. With 30 keystrokes, you'd have to look up what the main thread was doing at 30 different points in time.

[Perfetto](https://perfetto.dev/)'s Trace Processor lets you query the events Chrome recorded without installing a database or loading the data into one yourself.[^2] Here are three things I used SQL for in this post.

| In the Performance panel                                        | In SQL                                                                      | Question                                                              |
| --------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Compare the positions of two bars                               | Match events by navigation ID and subtract their start times                | How long after navigation started did the first content appear?       |
| Drag over an interval and read the time spent on tasks          | Find overlapping tasks and sum just the overlap                             | How much time went into layout between the document change and FCP?   |
| Draw a vertical line at a keypress and find the bars it crosses | Check whether the input timestamp falls between the start and end of a task | How much longer did the task in progress run after the input arrived? |

Putting those numbers side by side tells me which recording to reopen and where to zoom in. I'll start with the first contentful paint on my blog, then type into Naver's search box after the first content appears.

## One timeline bar, one row

[Download the sample traces and SQL](/demos/perfetto-sql-chrome-trace/traces.zip)

Under `samples` you'll find five recordings of my home page (`home`) and five of the post (`react`).[^3] Start with two files. We'll build the query on `react-1.json` and check the math on `react-4.json`, where a layout straddles FCP.

1. In the [Perfetto UI](https://ui.perfetto.dev/), choose Open trace file and select `samples/react-1.json`.
2. Paste the query below into Query (SQL). It's also in `inventory.sql` in the archive.
3. Press Cmd+Enter (Ctrl+Enter on Windows). You should see nine `Layout` events.

I kept just the events we'll need from the main thread of the renderer that opened the blog. Start times and durations are unchanged. Your own recordings will include work on other threads.

Each `Layout` bar in the Performance panel corresponds to a row in Perfetto's `slice` table. The label is `name`, the start time is `ts`, and the width is `dur`. Perfetto uses nanoseconds, so divide by a million for milliseconds.[^4]

### What's in my trace?

When I open an unfamiliar trace, I run `inventory.sql` to count the rows for each event name. In [PerfettoSQL](https://perfetto.dev/docs/analysis/perfetto-sql-getting-started), `COUNT(*) FILTER (WHERE ...)` lets you count a subset alongside the total.

```sql
SELECT name, COUNT(*) AS events,
       COUNT(DISTINCT track_id) AS tracks,
       COUNT(*) FILTER (WHERE dur < 0) AS unfinished
FROM slice
WHERE name IN ('navigationStart', 'CommitLoad', 'Layout',
               'firstContentfulPaint', 'Paint', 'RunTask')
GROUP BY name
ORDER BY name
```

The sample has 9 `Layout`, 30 `Paint`, and 840 `RunTask` events, all on one track. None have an unknown end time (`dur < 0`). The original recording has 17 layouts on 2 tracks and 11,576 tasks on 67 tracks. Thirteen tasks have no end time, so exclude them when summing durations. Instant events have `dur = 0` and pass that check.

To see which of the nine layouts started before the first content appeared, I listed them in chronological order with `first.sql`.

```sql
SELECT s.name, ROUND(s.dur / 1e6, 3) AS ms,
       SUBSTR(COALESCE(
         EXTRACT_ARG(s.arg_set_id, 'args.beginData.frame'),
         EXTRACT_ARG(s.arg_set_id, 'args.frame')
       ), 1, 6) AS frame,
       EXTRACT_ARG(s.arg_set_id, 'args.beginData.dirtyObjects') AS dirty
FROM slice s
WHERE s.name IN ('Layout', 'firstContentfulPaint')
ORDER BY s.ts
```

![Running first.sql on react-1.json in Perfetto's Query (SQL) view. Row six of ten is firstContentfulPaint.](./images/perfetto-sql/first.png)

The sixth of ten rows is `firstContentfulPaint`. Since `ORDER BY s.ts` sorts by start time, the five layouts above it all started before FCP.

Here are just those six rows. The `ms` column gives each event's duration.

| name                 |     ms | frame  | dirty |
| -------------------- | -----: | ------ | ----: |
| Layout               |  0.115 | 79398E |     3 |
| Layout               |  0.048 | 43D9CE |     3 |
| Layout               | 79.992 | 79398E |  1861 |
| Layout               |  0.020 | B74616 |     3 |
| Layout               |  0.024 | 43D9CE |     2 |
| firstContentfulPaint |      0 | 79398E |  NULL |

The duration of `firstContentfulPaint` is zero because it marks a point in time. To find out how long the page took to show content, subtract the navigation start time from this row's `ts`.

The other two columns come from properties Chrome recorded for each bar. Pass the row's argument set ID (`arg_set_id`) and a key to [`EXTRACT_ARG()`](https://perfetto.dev/docs/analysis/perfetto-sql-getting-started) to retrieve one value. The frame ID lives in `args.beginData.frame` for `Layout` and `args.frame` for FCP. I used `COALESCE` to pick whichever was present. The `dirty` column counts layout objects marked for recalculation. They don't map one to one to DOM nodes.

A frame here means something different from a frame in 60 frames per second. For instance, a document embedded in an [`iframe`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe) gets its own frame ID. A different ID alone doesn't prove that an event came from an iframe. I've shown just the first six characters. The 79.992ms layout and FCP share a frame ID.

### How did I know to look for `args.beginData.frame`?

Chrome writes different properties to JSON for each event type. You can look up the keys as you go. Pick the longest layout and list all its properties with `keys.sql`.

```sql
SELECT a.key, a.display_value
FROM args a
WHERE a.arg_set_id = (
  SELECT arg_set_id FROM slice
  WHERE name = 'Layout' AND dur >= 0
  ORDER BY dur DESC LIMIT 1
)
ORDER BY a.key
```

This excerpt has `args.beginData.frame`, `args.beginData.dirtyObjects`, and `args.beginData.totalObjects`. The last two are both 1,861. The `display_value` string is convenient for inspection. For numeric comparisons, use `EXTRACT_ARG()` to get the original type.

What happens if we sum durations with `args` still joined? I deliberately got this wrong in `join.sql`.

```sql
SELECT COUNT(*) AS rows_after_join, COUNT(DISTINCT s.id) AS layouts,
       ROUND(SUM(s.dur) / 1e6, 3) AS ms
FROM slice s JOIN args a USING (arg_set_id)
WHERE s.name = 'Layout' AND s.dur >= 0
```

Nine layouts turned into 31 rows totaling 253.631ms. Eight layouts had three properties each, and one had four extra stack properties, giving 8 × 3 + 7 = 31. Using `COUNT(DISTINCT s.id)` fixed the count but left the sum wrong. With `SUM(DISTINCT s.dur)`, two tasks that happened to take the same time would count only once.

Remove `JOIN args a USING (arg_set_id)` and the total layout time is 82.305ms. To keep one row per task, extract a property as a column or collect distinct slice IDs matching the property filter and join those IDs back to the original table.

## Telling documents apart on the same thread

Could we work backwards from FCP to the nearest `navigationStart`? I listed just navigation starts and FCP in time order in the same file.

```sql
SELECT tt.utid, t.name, s.name AS event,
       EXTRACT_ARG(s.arg_set_id, 'args.data.documentLoaderURL') AS url,
       SUBSTR(EXTRACT_ARG(s.arg_set_id, 'args.data.navigationId'), 1, 6) AS nav,
       SUBSTR(EXTRACT_ARG(s.arg_set_id, 'args.frame'), 1, 6) AS frame
FROM slice s
JOIN thread_track tt ON tt.id = s.track_id
JOIN thread t USING (utid)
WHERE s.name IN ('navigationStart', 'firstContentfulPaint')
ORDER BY s.ts
```

I followed the track holding the slice (`thread_track`) to its thread (`thread`). All five rows are on the same renderer main thread (`CrRendererMain`). Perfetto assigns a `utid` to identify each thread within the recording.

| Event                | URL               | Navigation ID | Frame ID |
| -------------------- | ----------------- | ------------- | -------- |
| navigationStart      | Previous post URL | B37989        | 79398E   |
| navigationStart      | Empty string      | F3C47D        | 79398E   |
| navigationStart      | Empty string      | EACA7C        | B74616   |
| navigationStart      | Empty string      | DDB211        | 43D9CE   |
| firstContentfulPaint | NULL              | B37989        | 79398E   |

The closest event is row four. Matching the frame ID too gives row two. Only by comparing the navigation ID (`navigationId`) on FCP do we get row one.

A `Layout` has no navigation ID. I paired the endpoints by navigation ID first, then selected layouts on the same track and frame between them. That leaves the first and third rows of the original table, totaling 80.107ms.

The 0.115ms layout bothered me. Two different navigations started in the same frame. Just as a tab can stay open while you visit a new URL, a frame can survive a change of document. Which document was in the frame when that 0.115ms layout began?

## Work in the same frame before the post opened

I added `CommitLoad`, which Chrome records when it switches documents. Assuming the file contains a single navigation to the blog URL, this query lists events in that frame relative to navigation start.

```sql
SELECT s.name, ROUND((s.ts - n.ts) / 1e6, 3) AS start_ms,
       ROUND(s.dur / 1e6, 3) AS ms
FROM slice n
JOIN slice s ON s.track_id = n.track_id
WHERE n.name = 'navigationStart'
  AND EXTRACT_ARG(n.arg_set_id, 'args.data.documentLoaderURL')
      LIKE 'http://127.0.0.1:38419/%'
  AND s.name IN ('CommitLoad', 'Layout', 'firstContentfulPaint')
  AND COALESCE(EXTRACT_ARG(s.arg_set_id, 'args.data.frame'),
               EXTRACT_ARG(s.arg_set_id, 'args.beginData.frame'),
               EXTRACT_ARG(s.arg_set_id, 'args.frame'))
      = EXTRACT_ARG(n.arg_set_id, 'args.frame')
ORDER BY s.ts
```

| Event                | Since navigation start (ms) | Duration (ms) |
| -------------------- | --------------------------: | ------------: |
| Layout               |                      75.831 |         0.115 |
| CommitLoad           |                     158.027 |         0.011 |
| Layout               |                     198.357 |        79.992 |
| firstContentfulPaint |                     348.261 |             0 |

The 0.115ms layout ended about 82ms before the switch to the post. In the original trace, the preceding `ParseHTML` had an empty URL. The first `ParseHTML` with the post URL appeared only 161.01ms after navigation started. I left `ParseHTML` out of the sample, but `CommitLoad` alone distinguishes the two layouts.

Here's how the count changes with the question. Each row covers the same main thread from navigation start to FCP.

| Layouts included                           | Count | Total (ms) |
| ------------------------------------------ | ----: | ---------: |
| All frames on the main thread              |     5 |     80.199 |
| Only the frame that recorded FCP           |     2 |     80.107 |
| Only after that frame switched to the post |     1 |     79.992 |

If I wanted total time the main thread spent on layout, I'd include other frames too. To see how much of the post's layout time came from the table of contents, I used the last row.

## How much of a layout that straddles FCP should count?

On the fourth load, `react-4.json`, FCP occurred 371.925ms after navigation started. A layout started at 370.196ms, ran for 1.825ms, and ended at 372.021ms.

```text
370.196ms                 371.925ms   372.021ms
Layout 시작                    FCP     Layout 끝
|--------- 1.729ms -----------| 0.096ms |
```

Counting by start time alone includes 0.096ms after FCP. Requiring the layout to finish before FCP drops the preceding 1.729ms too. I wanted main-thread layout time up to FCP, so I counted one layout and added 1.729ms. Overlap alone can't tell us whether that work was necessary for the first paint or which screen used the result.

To get the overlap, subtract the later start from the earlier end. Here's `layout.sql`, combining that calculation with the frame, navigation ID, and document switch.

```sql
WITH nav AS (
  SELECT ts, track_id,
         EXTRACT_ARG(arg_set_id, 'args.data.documentLoaderURL') AS url,
         EXTRACT_ARG(arg_set_id, 'args.frame') AS frame_id,
         EXTRACT_ARG(arg_set_id, 'args.data.navigationId') AS nav_id
  FROM slice
  WHERE name = 'navigationStart'
    AND EXTRACT_ARG(arg_set_id, 'args.data.isOutermostMainFrame') = 1
    AND EXTRACT_ARG(arg_set_id, 'args.data.documentLoaderURL')
        LIKE 'http://127.0.0.1:38419/%'
),
windowed AS (
  SELECT n.*, c.ts AS committed, f.ts AS fcp
  FROM nav n
  JOIN slice c ON c.track_id = n.track_id
    AND c.name = 'CommitLoad' AND c.ts >= n.ts
    AND EXTRACT_ARG(c.arg_set_id, 'args.data.frame') = n.frame_id
    AND EXTRACT_ARG(c.arg_set_id, 'args.data.url') = n.url
  JOIN slice f ON f.track_id = n.track_id
    AND f.ts >= c.ts AND f.name = 'firstContentfulPaint'
    AND EXTRACT_ARG(f.arg_set_id, 'args.data.navigationId') = n.nav_id
)
SELECT w.url, w.nav_id, ROUND((w.fcp - w.ts) / 1e6, 3) AS fcp_ms,
       COUNT(s.id) AS layouts,
       ROUND(COALESCE(SUM(MIN(s.ts + s.dur, w.fcp) - MAX(s.ts, w.committed)), 0) / 1e6, 3) AS layout_ms,
       ROUND(MAX(MIN(s.ts + s.dur, w.fcp) - MAX(s.ts, w.committed)) / 1e6, 3) AS longest_ms
FROM windowed w
LEFT JOIN slice s ON s.track_id = w.track_id
  AND s.name = 'Layout' AND s.dur >= 0
  AND s.ts < w.fcp AND s.ts + s.dur > w.committed
  AND EXTRACT_ARG(s.arg_set_id, 'args.beginData.frame') = w.frame_id
GROUP BY w.url, w.nav_id, w.ts, w.fcp
```

The two clocks start at different times. The `fcp_ms` interval starts at `navigationStart`. The `layout_ms` total starts at the switch to the new document (`CommitLoad`). Both stop at FCP.

1. In `nav`, select navigations to the blog. A subframe could load the same site, so use `isOutermostMainFrame` to keep only the outermost frame.
2. In `windowed`, match the document switch by frame and URL and FCP by navigation ID. To inspect this step, replace everything from the final `SELECT w.url` onward with `SELECT * FROM windowed`. A single navigation like the one here should give one row. Check the matches if there are redirects or repeated visits to the same URL.
3. For each layout, compute the time inside the window. With two arguments, `MIN` picks the earlier timestamp in that row. The sum of the resulting lengths is `layout_ms`, and the largest is `longest_ms`.

**An empty result and a row with zero layouts mean different things.** If FCP is missing, the second step's `JOIN` drops the navigation. The final `LEFT JOIN` keeps a navigation even without layouts. In that case `COUNT(*)` counts the surviving row, while `COUNT(s.id)` counts only non-null layout IDs and returns zero.

This query double-counts overlapping layouts. I checked all ten samples and found no overlapping `Layout` events on the same thread. Including several event types changes things.

### Checking 84.304ms one row at a time

Running `layout.sql` on `react-4.json` gives three layouts totaling 84.304ms. How could I check that sum without knowing that the last layout crossed FCP?

I removed the aggregation to inspect each row. I kept `layout.sql` through `windowed` and replaced the final `SELECT` with the following. The sample's `rows.sql` includes the entire query.

```sql
SELECT ROUND((s.ts - w.ts) / 1e6, 3) AS start_ms,
       ROUND((s.ts + s.dur - w.ts) / 1e6, 3) AS end_ms,
       ROUND((w.fcp - w.ts) / 1e6, 3) AS fcp_ms,
       ROUND(s.dur / 1e6, 3) AS full_ms,
       ROUND(MAX(0, MIN(s.ts + s.dur, w.fcp)
                    - MAX(s.ts, w.committed)) / 1e6, 3) AS counted_ms
FROM windowed w JOIN slice s ON s.track_id = w.track_id
WHERE s.name = 'Layout' AND s.dur >= 0
  AND EXTRACT_ARG(s.arg_set_id, 'args.beginData.frame') = w.frame_id
ORDER BY s.ts
```

I dropped the time condition from the join to see all layouts in the frame, including those outside the window. For disjoint intervals the subtraction gives a negative result, so `MAX(0, ...)` clips it to zero.

![Result of rows.sql on react-4.json. Row four shows 1.825 for full_ms and 1.729 for counted_ms.](./images/perfetto-sql/rows.png)

Reading by start time, the first row predates the document switch and the last two follow FCP. All three contribute zero, leaving the middle three.

| Start (ms) | End (ms) | Full duration (ms) | Counted (ms) |
| ---------: | -------: | -----------------: | -----------: |
|    204.360 |  286.851 |             82.491 |       82.491 |
|    352.570 |  352.654 |              0.084 |        0.084 |
|    370.196 |  372.021 |              1.825 |        1.729 |

Only the last row has different durations. We subtract 370.196ms from FCP at 371.925ms instead of the end at 372.021ms. The right column adds up to 82.491 + 0.084 + 1.729 = 84.304ms.

Checking just the total misses a trap. Run `SUM(counted_ms)` with `COUNT(*)` on the output of `rows.sql` and you get 84.304ms across **six** layouts. Adding zero leaves the sum unchanged, but each row still counts. Here `COUNT(*) FILTER (WHERE counted_ms > 0)` gives three. In `layout.sql`, the join already excludes rows outside the window, so `COUNT(s.id)` gives the same count.

Check counts and sums separately on other files too. Rounding each row before adding can give a slightly different answer from rounding the sum once. For small discrepancies, compare unrounded nanoseconds.

## Where 80ms went inside a 102ms task

Back in `react-1.json`, I looked for bars enclosing the longest `Layout`. Given a slice ID, [`ancestor_slice()`](https://perfetto.dev/docs/analysis/perfetto-sql-getting-started) returns one row for each enclosing slice. This sample contains only the main thread.

```sql
SELECT a.name, ROUND(a.dur / 1e6, 3) AS ms
FROM ancestor_slice((
  SELECT id FROM slice
  WHERE name = 'Layout'
  ORDER BY dur DESC LIMIT 1
)) a
ORDER BY a.depth
```

The `RunTask` took 102.165ms and the `ThreadControllerImpl::RunTask` inside it took 102.147ms. Add those to the 79.992ms layout and you get over 284ms for a single task lasting about 102ms.

What happened in the other 22ms? I used [`descendant_slice()`](https://perfetto.dev/docs/analysis/perfetto-sql-getting-started) to pull out the bars inside that task.

```sql
WITH longest AS (
  SELECT id FROM slice
  WHERE name = 'Layout'
  ORDER BY dur DESC LIMIT 1
),
task AS (
  SELECT a.id FROM longest l
  JOIN ancestor_slice(l.id) a
  WHERE a.name = 'RunTask'
  ORDER BY a.depth DESC LIMIT 1
)
SELECT s.name, ROUND(s.dur / 1e6, 3) AS ms, s.depth
FROM task t JOIN descendant_slice(t.id) s
WHERE s.name IN ('UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint')
ORDER BY s.ts, s.depth
```

Here are just the rows at `depth` 2 in the sample. Depth depends on which intervening events survived the extraction. Don't filter the original trace by the same number.

| Task             | Time (ms) |
| ---------------- | --------: |
| UpdateLayoutTree |     7.989 |
| Layout           |    79.992 |
| UpdateLayoutTree |     0.102 |
| Layout           |     0.020 |
| PrePaint         |     7.136 |
| Paint            |     5.887 |

We can see `UpdateLayoutTree` recalculating styles, `PrePaint` preparing to paint, and `Paint` recording drawing commands. The query also shows a 0.048ms `Layout` inside the first `UpdateLayoutTree`. That's row two in the first table. Summing `WHERE name IN ('UpdateLayoutTree', 'Layout')` to get style and layout time would count those 0.048ms twice.

Even a single name can cause trouble. The 5.887ms `Paint` contains two smaller `Paint` events. How much time went into painting across the entire file?

```sql
SELECT COUNT(*) AS paints, ROUND(SUM(s.dur) / 1e6, 3) AS total_ms,
       ROUND(SUM(s.dur) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM ancestor_slice(s.id) a WHERE a.name = 'Paint'
       )) / 1e6, 3) AS outer_ms
FROM slice s
WHERE s.name = 'Paint' AND s.dur >= 0
```

![Running paint.sql on react-1.json. All 30 Paint events on the track total 10.727ms. The outermost ones total 7.81ms.](./images/perfetto-sql/paint.png)

In `react-1.json`, all 30 paints add up to 10.727ms. Exclude events with another `Paint` as an ancestor and you get 7.810ms. That's a 37% overcount on the same main thread. In `home-1.json`, the sum dropped from 4.374ms to 3.241ms. This works for nested bars on one track. Ancestry alone can't identify concurrent work on different threads.

## When did the table of contents read the scroll position?

Following the ancestors of the 79.992ms layout turned up no JavaScript function. I searched the entire recording for layouts where Chrome recorded a call stack. I kept only the top function's name, file, line, and column in the sample.

```sql
SELECT ROUND(s.dur / 1e6, 3) AS ms,
       EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].functionName') AS fn,
       EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].url') AS url,
       EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].lineNumber') AS line,
       EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].columnNumber') AS col
FROM slice s
WHERE s.name = 'Layout' AND s.dur >= 0
ORDER BY s.dur DESC
```

The longest row in `react-1.json` has `NULL` for both function and URL. The next longest, at 1.679ms, points to function `e` in `31mgo2y7eqhai.js` at line 1, column 6885. According to `commit.sql`, it started at 365.039ms, or 16.778ms after FCP. That's why it didn't count toward the first paint.

In the build I measured, line 1, column 6885 pointed to the start of `scrollY` in `window.scrollY`. The code then subtracted the viewport height from the document height and computed scroll progress. That sequence led me to the [table of contents component's `update` function](https://github.com/yceffort/blog/blob/ec56d15943d5fbb5aadf3147737590e6aa0a35a3/packages/shared/src/components/FloatingToc.tsx#L144-L158).

```tsx
useEffect(() => {
  const update = () => {
    const scrollTop = window.scrollY
    const docHeight = document.documentElement.scrollHeight - window.innerHeight
    const p = docHeight > 0 ? (scrollTop / docHeight) * 100 : 0
    setProgress(Math.min(100, Math.max(0, p)))
    setShowScrollTop(scrollTop > 50)
  }
  window.addEventListener('scroll', update, {
    passive: true,
  })
  update()
  return () => window.removeEventListener('scroll', update)
}, [])
```

There are two ways to call `update`. On scroll, the browser invokes the listener. On mount, `useEffect` calls `update()` directly right after registering the listener. That's how it ended up in a recording where I never scrolled.

Finding the read of [`scrollY`](https://developer.mozilla.org/en-US/docs/Web/API/Window/scrollY) doesn't tell me whether this function invalidated layout. To investigate forced synchronous layout, check which code changed styles or the DOM before the read.[^5] Recording settings can also omit stacks. A `NULL` alone doesn't rule out JavaScript.

### Did the layout requested by the table of contents always start after FCP?

I could now look up the same location across five traces by file, line, and column instead of searching for a function called `e`. These coordinates apply only to this build. After a rebuild, check `stack.sql` again because the bundle name or position may change.

```sql
WITH fcp AS (
  SELECT track_id, ts FROM slice WHERE name = 'firstContentfulPaint'
)
SELECT ROUND((s.ts - f.ts) / 1e6, 3) AS from_fcp_ms,
       ROUND(s.dur / 1e6, 3) AS layout_ms
FROM slice s JOIN fcp f USING (track_id)
WHERE s.name = 'Layout'
  AND EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].url')
      LIKE '%/31mgo2y7eqhai.js'
  AND EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].lineNumber') = 1
  AND EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].columnNumber') = 6885
```

Each track in the post samples has just one FCP, which makes this join possible. The `from_fcp_ms` column subtracts FCP from the layout start time. A negative value means layout started before content appeared.

| File    | Start relative to FCP (ms) | Layout time (ms) |
| ------- | -------------------------: | ---------------: |
| react-1 |                     16.778 |            1.679 |
| react-2 |                     20.155 |            1.639 |
| react-3 |                      2.394 |            1.746 |
| react-4 |                     -1.729 |            1.825 |
| react-5 |                     10.913 |            1.859 |

Only one row is negative. The -1.729ms offset and 1.825ms duration in `react-4` are the numbers we checked with `rows.sql`. The layout we split at FCP happened when the table of contents read the scroll position.

Would I change the table of contents first? In the fourth trace, layout took 84.304ms between the document switch and FCP. The `scrollY` read accounted for 1.729ms of overlap (2.05%). The new document's first layout alone took 82.491ms (97.85%).

**Would deleting this code save 1.729ms?** Even without the read, Chrome might do the same layout later to draw the next frame. To measure the difference, keep the space occupied by the table of contents, skip only the initial `update()`, and measure FCP again. I left the code unchanged for this experiment.

## Running the same query ten times

The [Trace Processor CLI](https://perfetto.dev/docs/analysis/trace-processor) saves you from opening each file and pasting the query again. I ran the following from the directory where I extracted the archive.

```bash
curl -fsSL https://get.perfetto.dev/trace_processor -o trace_processor
for file in samples/*.json; do
  echo "$file"
  python3 trace_processor query -f layout.sql "$file"
done
```

Here are five visits to each page. I omitted the URLs and navigation IDs. Times are in milliseconds. I counted only layouts in the outermost frame that overlapped the window from the document switch to FCP.

| File    |     FCP | Count | Total layout time | Longest layout |
| ------- | ------: | ----: | ----------------: | -------------: |
| home-1  | 672.111 |     4 |            41.532 |         41.246 |
| home-2  | 299.957 |     2 |             40.74 |         40.675 |
| home-3  | 298.868 |     2 |            42.225 |         42.118 |
| home-4  | 322.918 |     2 |            42.858 |          42.78 |
| home-5  | 320.192 |     2 |            44.049 |         43.989 |
| react-1 | 348.261 |     1 |            79.992 |         79.992 |
| react-2 | 354.924 |     1 |            79.958 |         79.958 |
| react-3 | 334.582 |     2 |            80.197 |         80.115 |
| react-4 | 371.925 |     3 |            84.304 |         82.491 |
| react-5 | 362.095 |     2 |             88.32 |         88.244 |

The median count was two on both pages. Median layout time was 42.225ms on the home page and 80.197ms on the post. Even the post's fastest run (79.958ms) took longer than the slowest home page run (44.049ms).

### Less than 1ms apart in layout time, 372ms apart in FCP

The latest FCP came from my first visit to the home page, `home-1.json`. At 672.111ms it trailed the second run's 299.957ms by about 372ms. Layout took 41.532ms and 40.740ms respectively, less than 1ms apart. Looking only at medians would have hidden that gap.

Running `commit.sql` on `home-1.json` showed one layout ending at 361.952ms and the next starting at 665.462ms. Was the main thread busy for those 303.510ms? I converted both timestamps to nanoseconds and summed just the portions of `RunTask` inside the gap. This query uses the single main thread in the `home-1.json` excerpt.

```sql
WITH gap AS (
  SELECT ts + 361952000 AS lo, ts + 665462000 AS hi
  FROM slice
  WHERE name = 'navigationStart'
    AND EXTRACT_ARG(arg_set_id, 'args.data.documentLoaderURL')
        = 'http://127.0.0.1:38419/'
)
SELECT COUNT(*) AS tasks,
       SUM(MIN(s.ts + s.dur, hi) - MAX(s.ts, lo)) / 1e6 AS task_ms
FROM slice s CROSS JOIN gap
WHERE s.name = 'RunTask' AND s.dur >= 0
  AND s.ts < hi AND s.ts + s.dur > lo
```

All 163 tasks together took just 33.897ms. A single long JavaScript task seems unlikely to explain most of the gap. I can't tell here whether Chrome spent the rest waiting for the network or a chance to draw. I'd have to line up network requests and work on other threads in the original trace.

## Is the page visible as soon as the main thread finishes painting?

The main thread gives us one more clue. In [Chrome's rendering pipeline](https://developer.chrome.com/docs/chromium/renderingng-architecture), `Commit` hands state to the compositor for compositing. The similarly named `CommitLoad` marked a document change earlier. How long after that handoff did content become visible?

```sql
WITH nav AS (
  SELECT ts, track_id,
         EXTRACT_ARG(arg_set_id, 'args.frame') AS frame,
         EXTRACT_ARG(arg_set_id, 'args.data.navigationId') AS nav_id
  FROM slice
  WHERE name = 'navigationStart'
    AND EXTRACT_ARG(arg_set_id, 'args.data.documentLoaderURL')
        = 'http://127.0.0.1:38419/'
)
SELECT s.name, ROUND((s.ts - n.ts) / 1e6, 3) AS start_ms,
       ROUND((s.ts + s.dur - n.ts) / 1e6, 3) AS end_ms
FROM nav n JOIN slice s ON s.track_id = n.track_id
WHERE s.ts >= n.ts AND s.dur >= 0 AND (
  s.name = 'Commit'
  OR (s.name IN ('Paint', 'MarkLoad')
      AND EXTRACT_ARG(s.arg_set_id, 'args.data.frame') = n.frame)
  OR (s.name = 'firstContentfulPaint'
      AND EXTRACT_ARG(s.arg_set_id, 'args.data.navigationId') = n.nav_id)
)
ORDER BY s.ts
```

I ran `phases.sql` on the five home page traces. The table shows when the first `Paint` started and the first `Commit` ended. I matched the frame ID for `Paint`. These `Commit` events have no frame ID, so I took the first one on the same track after navigation started. That can't reliably distinguish documents sharing a track. Chrome records the document's [`load` event](https://developer.mozilla.org/en-US/docs/Web/API/Window/load_event) as `MarkLoad`. All times are milliseconds since navigation start, except the final interval.

| File   | First Paint start | First Commit end | MarkLoad |     FCP | First Commit end to FCP |
| ------ | ----------------: | ---------------: | -------: | ------: | ----------------------: |
| home-1 |           312.595 |          316.802 |  664.981 | 672.111 |                 355.309 |
| home-2 |           239.140 |          242.774 |  274.786 | 299.957 |                  57.183 |
| home-3 |           234.282 |          237.923 |  271.113 | 298.868 |                  60.945 |
| home-4 |           253.267 |          257.075 |  288.744 | 322.918 |                  65.843 |
| home-5 |           249.688 |          253.358 |  286.753 | 320.192 |                  66.834 |

On the first visit Chrome started recording drawing commands at 312.595ms. Content appeared at 672.111ms. The left edge of the first `Paint` bar in the Performance panel gives a time 359.516ms earlier than FCP.

FCP differed by 372.154ms between the first two files. By the end of the first `Commit`, the gap was 74.028ms. The other 298.126ms accumulated between the end of that commit and FCP.

We can't attribute those 355.309ms to the GPU. There were six commits before FCP in `home-1`, and the query doesn't connect the first visible content to any particular commit. Nor does `MarkLoad` preceding FCP by 7.130ms prove Chrome held off painting until the page loaded.

Back in the Performance panel, I'd select 316.802ms to 672.111ms in `home-1`. I'd use the original trace to check which frame reached the screen and whether any resources were still outstanding. SQL helped narrow ten files down to one interval worth a closer look.

## What did Chrome do in the first half second after Naver appeared?

So far FCP has been the point where we stopped counting. This time we'll start there. Imagine opening [Naver](https://www.naver.com/) and typing a search right away. How much work does the main thread still have to do when content first appears?

[Download the Naver trace excerpts and SQL](/demos/perfetto-sql-chrome-trace/naver.zip)

Extract the archive, open `samples/naver-2.json` in Perfetto, and run `naver.sql`. In the 500ms after FCP, only one task ran longer than 50ms. It took 54.467ms.[^6] Was the main thread idle for the other 445.533ms?

```sql
WITH nav AS (
  SELECT track_id, ts,
         EXTRACT_ARG(arg_set_id, 'args.data.navigationId') AS nav_id
  FROM slice
  WHERE name = 'navigationStart'
    AND EXTRACT_ARG(arg_set_id, 'args.data.isOutermostMainFrame') = 1
    AND EXTRACT_ARG(arg_set_id, 'args.data.documentLoaderURL') = 'https://www.naver.com/'
),
bounds AS (
  SELECT n.track_id, n.ts AS start, f.ts AS fcp
  FROM nav n JOIN slice f ON f.track_id = n.track_id
    AND f.name = 'firstContentfulPaint'
    AND EXTRACT_ARG(f.arg_set_id, 'args.data.navigationId') = n.nav_id
),
windows AS (
  SELECT track_id, 'before' AS phase, start AS lo, fcp AS hi FROM bounds
  UNION ALL
  SELECT track_id, 'after', fcp, fcp + 500000000 FROM bounds
),
tasks AS (
  SELECT phase, hi - lo AS span, s.dur,
         MIN(s.ts + s.dur, hi) - MAX(s.ts, lo) AS overlap_ns
  FROM windows w JOIN slice s ON s.track_id = w.track_id
    AND s.name = 'RunTask' AND s.dur > 0
    AND s.ts < hi AND s.ts + s.dur > lo
)
SELECT phase, ROUND(span / 1e6, 3) AS window_ms, COUNT(*) AS tasks,
       ROUND(SUM(overlap_ns) / 1e6, 3) AS busy_ms,
       ROUND(SUM(CASE WHEN dur > 50000000 THEN overlap_ns ELSE 0 END) / 1e6, 3) AS over_50_ms
FROM tasks GROUP BY phase, span ORDER BY phase DESC
```

| phase  | window_ms | tasks | busy_ms | over_50_ms |
| ------ | --------: | ----: | ------: | ---------: |
| before |   313.130 |   316 |  57.786 |          0 |
| after  |   500.000 |  2209 | 407.978 |     54.467 |

In `windows`, one row covers navigation start to FCP and another covers the next 500ms. I typed in both endpoints when investigating the 303.510ms gap on my blog. With `UNION ALL` combining the two windows, I no longer have to look them up for each file. A task crossing the boundary joins to both rows, contributing only the overlap to each.

In the `after` row, `busy_ms` shows that `RunTask` occupied 407.978ms out of 500ms on the main thread. Remove the one long task and 353.511ms remain. How long were the other 2,208 tasks?

I replaced the final `SELECT phase` in `naver.sql` with the following. The complete query is in `buckets.sql`.

```sql
SELECT CASE WHEN dur < 1000000 THEN 'A'
            WHEN dur <= 50000000 THEN 'B'
            ELSE 'C' END AS bucket,
       COUNT(*) AS tasks,
       ROUND(SUM(overlap_ns) / 1e6, 3) AS busy_ms
FROM tasks WHERE phase = 'after'
GROUP BY bucket ORDER BY bucket
```

| Group | Full task duration    | Count | Time inside the 500ms window (ms) |
| ----- | --------------------- | ----: | --------------------------------: |
| A     | Under 1ms             | 2,133 |                            65.855 |
| B     | 1ms to 50ms inclusive |    75 |                           287.656 |
| C     | Over 50ms             |     1 |                            54.467 |

Over 96% of the tasks lasted less than 1ms. Yet the 75 in the middle took the most time. I'd select the 500ms after FCP in the Performance panel and look for recurring functions in Bottom-up. Inspecting the longest bar alone tells me little about what the other 75 did.

### Does that hold across visits?

I opened Naver's home page ten times, each with a fresh profile.[^7] Put the `trace_processor` you downloaded earlier in the directory where you extracted the Naver examples and run the following.

```bash
for file in samples/naver-*.json; do
  echo "$file"
  python3 trace_processor query -f naver.sql "$file"
done
```

All times are in milliseconds. FCP comes from `window_ms` in the `before` row. The last two columns split the `after` row's `busy_ms` by task duration.

| Run |     FCP | Task time before FCP | Task time in the next 500ms | 50ms or less | Over 50ms |
| --: | ------: | -------------------: | --------------------------: | -----------: | --------: |
|   1 | 430.865 |               70.199 |                     454.454 |      198.130 |   256.324 |
|   2 | 313.130 |               57.786 |                     407.978 |      353.511 |    54.467 |
|   3 | 308.758 |               54.528 |                     416.141 |      359.839 |    56.302 |
|   4 | 315.857 |               72.359 |                     407.751 |      349.566 |    58.185 |
|   5 | 313.078 |               69.394 |                     415.674 |      353.721 |    61.953 |
|   6 | 310.305 |               67.432 |                     398.262 |      398.262 |     0.000 |
|   7 | 331.253 |               75.048 |                     399.099 |      399.099 |     0.000 |
|   8 | 316.291 |               71.064 |                     406.375 |      348.363 |    58.012 |
|   9 | 323.190 |               81.645 |                     402.646 |      346.824 |    55.822 |
|  10 | 348.857 |               51.508 |                     405.834 |      350.159 |    55.675 |

Across all ten runs, no task lasted over 50ms between navigation start and FCP. In the next 500ms, the median total task time was 407.063ms. Two runs had no tasks over 50ms in that window. Runs six and seven still spent about 400ms each on tasks, within 10ms of run two (407.978ms), which had one long task.

We can also check the 256.324ms attributed to long tasks in the first trace. Run `detail.sql` on `naver-1.json` to get two rows.

| Start after FCP (ms) | Full duration (ms) | Time in window (ms) |
| -------------------: | -----------------: | ------------------: |
|              103.225 |             64.824 |              64.824 |
|              308.500 |            378.127 |             191.500 |

The second task started 308.500ms after FCP, leaving 191.500ms inside the window. We use the full duration (`dur`) to test the 50ms threshold, then add just the portion inside the window (`overlap_ns`). That's the same calculation we used to split the table of contents layout at FCP.

### How long would I wait after typing in the search box?

Seeing 407.978ms of work in 500ms doesn't mean someone pressing a key waited 407.978ms. With forty 10ms tasks, the browser might handle the input after the first one. I hadn't pressed any keys in those traces, so I opened Naver again and typed a single lowercase `a` in the search box without submitting the search.

I wanted the time between the keypress and the browser starting to process the event. Subtract `startTime` from [the Event Timing API's `processingStart`](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceEventTiming/processingStart) to get [input delay](https://web.dev/articles/optimize-input-delay). You can observe the first input separately with `first-input`.[^8] If pressing a key was your first action on a fresh page, `buffered: true` lets you read the recorded event even if you run this code afterwards. If you clicked the search box first, check `name` because that click may be the first input.

```js
const observer = new PerformanceObserver((list) => {
  const [entry] = list.getEntries()
  const [fcp] = performance.getEntriesByName('first-contentful-paint')
  console.table({
    name: entry.name,
    fromFcp: entry.startTime - fcp.startTime,
    inputDelay: entry.processingStart - entry.startTime,
    processing: entry.processingEnd - entry.processingStart,
    duration: entry.duration,
  })
  observer.disconnect()
})
observer.observe({type: 'first-input', buffered: true})
```

Initially I waited for the page to confirm FCP and focus in the search box before sending the key. Of the [20 inputs in that experiment](/demos/perfetto-sql-chrome-trace/naver-input.csv), nine arrived within 500ms of FCP. The longest delay was 1.4ms. But **the code checking whether it's time to send a key also runs on the main thread.** If a long task holds up that check until it finishes, we miss exactly the moment we're interested in.

### What if I press a key in the middle of a long task?

I went back to Chrome 159, the version I used to record Naver earlier. For each input I opened Naver in a fresh profile and recorded both the Chrome trace and Event Timing in the same tab. Once the page's `PerformanceObserver` reported FCP, I started a timer in Node.js outside the browser. When it fired, I sent a key via the Chrome DevTools Protocol's `Input.dispatchKeyEvent` without checking the page again.[^9] I didn't inject any extra work into Naver.

I sent the key 90ms to 115ms after receiving the FCP notification in ten runs and after 1,500ms in ten others. All 20 first inputs were `keydown` events, and the search box contained `a` every time. Whatever delay I set, I still had to check the trace to see if the input actually arrived during a long task.

[Download 20 Chrome 159 input trace excerpts, SQL, and results in CSV](/demos/perfetto-sql-chrome-trace/naver-keys.zip)

Open `samples/key-12.json` and run `input.sql`. In this file, `EventTiming` starts at the keypress. Look for a `RunTask` lasting over 50ms that contains this instant. Earlier we calculated the overlap between two intervals. Here we just test whether one point falls inside an interval.

```sql
WITH nav AS (
  SELECT ts, track_id, EXTRACT_ARG(arg_set_id, 'args.frame') AS frame
  FROM slice WHERE name = 'navigationStart'
    AND EXTRACT_ARG(arg_set_id, 'args.data.documentLoaderURL') = 'https://www.naver.com/'
    AND EXTRACT_ARG(arg_set_id, 'args.data.isOutermostMainFrame') = 1
),
keys AS (
  SELECT n.track_id, e.ts AS pressed,
         EXTRACT_ARG(e.arg_set_id, 'args.data.processingStart')
         - EXTRACT_ARG(e.arg_set_id, 'args.data.timeStamp') AS delay_ms
  FROM nav n JOIN slice e ON e.name = 'EventTiming'
    AND EXTRACT_ARG(e.arg_set_id, 'args.data.frame') = n.frame
    AND EXTRACT_ARG(e.arg_set_id, 'args.data.type') = 'keydown'
)
SELECT ROUND(k.delay_ms, 3) AS delay_ms,
       ROUND(t.dur / 1e6, 3) AS task_ms,
       ROUND((t.ts + t.dur - k.pressed) / 1e6, 3) AS remaining_ms
FROM keys k LEFT JOIN slice t ON t.track_id = k.track_id
  AND t.name = 'RunTask' AND t.dur > 50000000
  AND t.ts <= k.pressed AND k.pressed < t.ts + t.dur
```

I matched `EventTiming` to the document by frame ID and searched the main thread that recorded the navigation for `RunTask`. Both `processingStart` and `timeStamp` are already in milliseconds. Perfetto's `ts` and `dur` are in nanoseconds, so I divided by a million. The `LEFT JOIN` preserves the input delay even if no long task overlaps.

The first time column comes from `from_fcp_ms` in `input.csv`. I subtracted FCP as reported by `PerformancePaintTiming` from the keypress timestamp. All 20 FCP values were multiples of 4ms. Using `firstContentfulPaint` in the raw trace shifts the result by a few milliseconds, so I rounded this column to whole milliseconds. Neither remaining task time nor input delay uses FCP.

| File   | Input after FCP (ms) | Full task (ms) | Remaining at input (ms) | Input delay (ms) |
| ------ | -------------------: | -------------: | ----------------------: | ---------------: |
| key-12 |                  143 |         61.731 |                  56.846 |           59.918 |
| key-01 |                  164 |         55.619 |                  13.424 |           16.598 |
| key-16 |                  165 |           NULL |                    NULL |            4.818 |

In run 12, the key arrived 4.885ms into the task. The browser started processing it 3.072ms after the remaining 56.846ms had elapsed. This query can't tell us what happened during those 3.072ms.

The last two rows caught my eye. In both cases I pressed the key about 165ms after FCP. In run one, the task still had 13.424ms to go. Run 16 had a 65.457ms task, but it ended 6.346ms before the keypress. The run with the longer task handled the input sooner.

| Input timing                                    | Count | Median delay (ms) | Min (ms) | Max (ms) |
| ----------------------------------------------- | ----: | ----------------: | -------: | -------: |
| Within 500ms of FCP, during a task over 50ms    |     9 |            39.638 |   16.598 |   59.918 |
| Within 500ms of FCP, outside such a task        |     1 |             4.818 |    4.818 |    4.818 |
| At least 1,500ms after FCP, outside such a task |    10 |             1.806 |    1.090 |    4.214 |

To see how busy the main thread was over 500ms, we added up all the tasks. Someone pressing a key doesn't have to wait for work that already finished. This time I looked for the end of the task running when the key arrived.

I deliberately timed the inputs to catch long tasks. Nine overlaps in ten attempts doesn't mean 90% of Naver visitors experience this delay. The first experiment reused an incognito tab in Chrome 152. This one used fresh profiles in Chrome 159, so the input method alone can't explain the difference. I measured time to the start of event processing. It may take longer for the character to appear.

### What was Chrome doing when I pressed the key?

I opened the 61.731ms task that held up input in run 12. It started before I typed anything, so I had little reason to start with autocomplete. Let's use `descendant_slice()` to look inside, just as we did with the 102ms task.

Run `work.sql` on `samples/key-12.json`. It matches `input.sql` through `keys`. I changed the final `SELECT` to return function calls, style recalculations, and layouts only when a qualifying task contains the input timestamp.

```sql
SELECT ROUND((s.ts - t.ts) / 1e6, 3) AS start_ms,
       s.name, ROUND(s.dur / 1e6, 3) AS ms,
       EXTRACT_ARG(s.arg_set_id, 'args.beginData.dirtyObjects') AS dirty,
       COALESCE(EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].url'),
                EXTRACT_ARG(s.arg_set_id, 'args.data.url')) AS script,
       COALESCE(EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].functionName'),
                EXTRACT_ARG(s.arg_set_id, 'args.data.functionName')) AS fn,
       COALESCE(EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].lineNumber'),
                EXTRACT_ARG(s.arg_set_id, 'args.data.lineNumber')) AS line,
       COALESCE(EXTRACT_ARG(s.arg_set_id, 'args.beginData.stackTrace[0].columnNumber'),
                EXTRACT_ARG(s.arg_set_id, 'args.data.columnNumber')) AS col
FROM keys k JOIN slice t ON t.track_id = k.track_id
  AND t.name = 'RunTask' AND t.dur > 50000000
  AND t.ts <= k.pressed AND k.pressed < t.ts + t.dur
JOIN descendant_slice(t.id) s
WHERE s.name IN ('FunctionCall', 'UpdateLayoutTree', 'Layout')
ORDER BY s.ts
```

A `FunctionCall` records the function name and source location under `args.data`. For `Layout` and `UpdateLayoutTree`, they're in the first stack frame. I used `COALESCE` to look in both places for the file, function (`fn`), line (`line`), and column (`col`).

Times start at zero when the long task begins. I've shortened the filenames. On this clock I pressed the key at 4.885ms.

| Start (ms) | Event            | Duration (ms) | Script | Dirty objects |
| ---------: | ---------------- | ------------: | ------ | ------------: |
|      0.014 | FunctionCall     |        60.704 | index  |               |
|     14.520 | UpdateLayoutTree |         0.142 | nlog2  |               |
|     14.666 | Layout           |         0.063 | nlog2  |             6 |
|     33.810 | UpdateLayoutTree |         2.863 | main   |               |
|     36.676 | Layout           |        15.676 | main   |         1,451 |
|     61.368 | FunctionCall     |         0.010 | index  |               |

The first `FunctionCall` was running when I pressed the key. Line 25, column 1377 of the [index bundle](https://pm.pstatic.net/resources/js/index.1872e9f7.js) points to `At`, which takes work off a queue and calls a callback. The name tells me little about what was happening on screen. But the two layout requests inside it came from different files.

The first came from line 13, column 129012 of the [nlog2 bundle](https://pm.pstatic.net/resources/js/nlog2.43919399.js). Like my table of contents, it read `window.scrollY`. Layout took 0.063ms.

The second came from line 5, column 11690 of the [main bundle](https://pm.pstatic.net/resources/js/main.3d00b444.js). It checks a cookie to see if the user has dismissed a tooltip and checks the element's position to decide whether to show it. Here's just the position check with more descriptive variable names.

```js
function checkPosition() {
  const top = elementRef.current?.getBoundingClientRect().top || 0
  if (top <= (window.innerHeight / 3) * 2) {
    setEnabled(true)
  }
}
```

Once again, `useEffect` registered a scroll listener and immediately called the function. When the code read the top coordinate of one element, Chrome spent 2.863ms updating styles and 15.676ms on layout. It had marked 1,451 objects for layout. That doesn't mean the tooltip changed all of them. Reading a coordinate can force Chrome to account for earlier changes made by other code.

I checked all nine long tasks that overlapped a keypress. In all nine, the same two locations triggered layout in the same order.[^10] The second layout took between 13.205ms and 20.166ms.

Did the tooltip make me wait 59.918ms in run 12? By the time the second style recalculation started at 33.810ms, 28.925ms had already passed since the keypress at 4.885ms. The 60.704ms function call includes both style recalculations and both layouts. Subtracting their combined 18.744ms leaves 41.960ms, including time before the keypress. This recording has no JavaScript CPU profile to break that down by function. I'd sample call stacks in the next recording and look inside this task again.

## What if my own trace returns no rows?

Choose how to record in the [Chrome DevTools Performance panel](https://developer.chrome.com/docs/devtools/performance/reference) based on what you want to measure.

- **For the initial page load**, click Record and reload. DevTools reloads the page and stops recording automatically a few seconds after the load finishes.
- **For input delay**, click Record first. Reload while recording, type in the search box, and click Stop once the character appears.

Use Save profile and open the [resulting JSON](https://perfetto.dev/docs/getting-started/other-formats) in Perfetto. Recording only the keypress on an already open page can leave `input.sql` with no rows even when `EventTiming` is present. It looks up input by the frame ID from `navigationStart`. Replace Naver's URL in `nav` with the URL you recorded.

If you run `layout.sql` unchanged on another site, nothing matches my local blog URL. Use `inspect.sql` to pick a navigation first.

```sql
WITH events AS (
  SELECT id, track_id, ts, name,
         EXTRACT_ARG(arg_set_id, 'args.data.documentLoaderURL') AS url,
         EXTRACT_ARG(arg_set_id, 'args.data.navigationId') AS nav_id,
         COALESCE(EXTRACT_ARG(arg_set_id, 'args.frame'),
                  EXTRACT_ARG(arg_set_id, 'args.data.frame')) AS frame_id
  FROM slice
  WHERE name IN ('navigationStart', 'CommitLoad', 'firstContentfulPaint')
)
SELECT n.id AS nav_slice, n.track_id, n.url, n.nav_id, n.frame_id,
       COUNT(DISTINCT f.id) AS fcps, COUNT(DISTINCT c.id) AS commits
FROM events n
LEFT JOIN events f ON f.name = 'firstContentfulPaint'
  AND f.track_id = n.track_id AND f.nav_id = n.nav_id AND f.ts >= n.ts
LEFT JOIN events c ON c.name = 'CommitLoad'
  AND c.track_id = n.track_id AND c.frame_id = n.frame_id
  AND c.ts BETWEEN n.ts AND f.ts
WHERE n.name = 'navigationStart' AND n.url <> ''
GROUP BY n.id
ORDER BY n.ts
```

I used `LEFT JOIN` to see where rows disappear. The `commits` column counts `CommitLoad` events with the same frame ID between navigation start and FCP. It doesn't check the URL yet. On `react-1.json` you get one row with both `fcps` and `commits` equal to 1.

| Result                                      | What to check next                                                                                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| No rows                                     | Look for `navigationStart` with `inventory.sql`. If present, replace `Layout` in `keys.sql` with `navigationStart` and look for the URL key. |
| `fcps = 0`                                  | No FCP on this track matches the navigation ID. The query will also report zero commits. Record again starting with a reload.                |
| `fcps = 1`, `commits = 0`                   | Check for `CommitLoad` and inspect `args.data.frame`. Falling back to navigation start may include the preceding blank document.             |
| Both are 1 but `layout.sql` returns nothing | Check `isOutermostMainFrame` and the URLs before and after the document switch. A redirect can change the URL.                               |
| Either count is at least 2                  | A join can duplicate layouts. Compare candidate timestamps and URLs before trusting the sum.                                                 |

For a one-off check, replace the two lines of the `LIKE` condition in `layout.sql` with something like `AND id = 0`. Pick that 0 from the `nav_slice` column returned by `inspect.sql`. Check the ID again after reopening the trace. Keep the URL condition when running across files.

I also tried the [forced reflow fixture](https://raw.githubusercontent.com/ChromeDevTools/devtools-frontend/5d25ab0f6c3fbf3bd98cd8e8a416a11ad428a135/front_end/panels/timeline/fixtures/traces/forced-reflow.json.gz) from Chrome DevTools. With just `LIKE 'https://%'` and no outermost frame check, I got three rows. Adding that check left only `https://www.w3schools.com/css/`, with FCP at 136.504ms and two layouts totaling 18.954ms. The [button click fixture](https://raw.githubusercontent.com/ChromeDevTools/devtools-frontend/5d25ab0f6c3fbf3bd98cd8e8a416a11ad428a135/front_end/panels/timeline/fixtures/traces/slow-interaction-button-click.json.gz) contains neither `navigationStart` nor FCP. We can't measure the initial paint from that file.

## Comparing the same metrics on your next pull request

The sample's `compare.py` reads CSV results from `layout.sql` for each file and computes medians and ranges by URL. All you need is the `trace_processor` from earlier and Python 3. Without arguments it reads the ten sample traces.

```bash
python3 compare.py
```

For a real pull request, pick one page and alternate between the old and new versions at the same URL. Match viewport size, CPU throttling, cache state, and login state. Record the same action on each visit. Put recordings in `before` and `after`, update the URL condition in `layout.sql`, and run the following.

```bash
python3 compare.py layout.sql before/*.json
python3 compare.py layout.sql after/*.json
```

The script expects one navigation per file. If it gets zero or multiple rows, it prints the filename and row count and stops. Suppose the slowest of five runs after the change is missing FCP. Silently dropping it could make the remaining four look like an improvement. Check that file with `inspect.sql` first.

The home page and post have different content, so the earlier table can't tell us the effect of a code change. Five runs also tell us little about rare slow cases. I keep the minimum and maximum alongside the median and use individual results to pick traces to reopen. For larger collections, [Batch Trace Processor](https://perfetto.dev/docs/analysis/batch-trace-processor) can run one query across many traces.

## Asking AI to analyze a trace

Suppose I ask how many layouts occurred before the first content appeared and the model says two. As we saw, matching the frame ID alone really does give two. To check the answer I need those rows. Put `CommitLoad` next to the start times and it's obvious that one layout predates the document switch.

I ask the coding agent to **show the rows it included and the ones it left out**. Try the following prompt from the extracted sample directory. It's also in `prompt.txt`.

```text
samples/react-1.json에서 글이 열리고 첫 콘텐츠가 보일 때까지 최상위 문서의 레이아웃 횟수와 누적 시간을 구해 줘.
먼저 python3 trace_processor query -f inventory.sql samples/react-1.json을 실행해 줘.
필요한 이벤트와 속성이 실제로 있는지 확인하고 없는 값은 추정하지 마.
탐색 ID, 프레임 ID, 문서 전환 시각과 FCP를 먼저 보여 줘.
각 Layout의 시작과 끝, 포함 여부와 이유, 실제로 더한 시간을 표로 남겨 줘.
집계 SQL은 candidate.sql로 저장하고 layout.sql과 같은 열 이름과 단위를 사용해 줘.
입력 파일과 기존 SQL은 수정하지 마. 관찰한 사실과 원인 가설은 구분해 줘.
```

Even when commands run locally, their output can reach the model. Production recordings may contain URL query strings and internal file paths. Keep only what you can share. In a chat without file access, provide the output of `inventory.sql` and a list of relevant keys, then run the proposed SQL locally.

### Checking the answer against another recording

What could go wrong if I accepted a query as soon as it returned one layout and 79.992ms for the first file? I wrote `uncut.sql` to demonstrate. It selects the right overlapping rows but adds each full `s.dur` instead of calculating the overlap.

```bash
python3 compare.py uncut.sql samples/react-1.json samples/react-4.json
python3 compare.py layout.sql samples/react-1.json samples/react-4.json
```

| File    | Count | Full durations | Overlap only |
| ------- | ----: | -------------: | -----------: |
| react-1 |     1 |       79.992ms |     79.992ms |
| react-4 |     3 |       84.400ms |     84.304ms |

Both answers agree on the first file. On the fourth, even the count is correct, but the sum is 0.096ms too high. I'd check the expression inside `SUM` before looking at the `WHERE` filter. Substitute the agent's `candidate.sql` for `uncut.sql` in the command above. If you get 84.400ms, try asking this before giving away the answer.

> Show the start and end of the layout that crosses FCP, along with FCP itself, in one row. Which two values did you subtract to get its contribution to the total?

Compare that row with row four from `rows.sql`. If the start and end agree but the query added `full_ms` instead of `counted_ms`, you've located the faulty expression. Save the reviewed SQL and run it on the next pull request without having to ask the model again.

### Following up on the same file

Starting the CLI from scratch for each query reloads the trace every time. In Trace Processor v60.0, `python3 trace_processor help agent` describes how to send multiple queries to a single loaded trace. Here's what I ran on macOS. The last command closes the session created here.

```bash
python3 trace_processor server unix --name blog-perfetto-demo --daemonize samples/react-1.json
python3 trace_processor query --remote blog-perfetto-demo -f inventory.sql
python3 trace_processor query --remote blog-perfetto-demo -f stack.sql
python3 trace_processor server kill blog-perfetto-demo
```

Perfetto also documents skills for Codex and Claude Code.[^11] I used the CLI directly without installing a skill.

## Which query should I start with on my own site?

Suppose someone reports that the first character occasionally appears late after a change to the search box. Sort long tasks by duration and the 65.457ms task in run 16 ranks ahead of the 61.731ms task in run 12. But the first one ended before the keypress. Following that ranking would push the task that actually held up input down the list.

Before writing SQL, decide **what one row represents and which column you'll sort by**. Here I'd want one row per keypress, sorted by input delay, longest first. That tells me which event belongs in `FROM` and what to attach with a `LEFT JOIN`. Start with inputs and attach the task running at each instant. That keeps slow inputs in the results even if no long task was running.

| Symptom                                                  | One row                    | Where to look first                                                            | Queries to adapt                                                                                   |
| -------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| First content appears later after a deployment           | One page visit             | Sort by latest FCP and check whether layout time also grew                     | `layout.sql` and `rows.sql` in the [blog samples](/demos/perfetto-sql-chrome-trace/traces.zip)     |
| The page stutters shortly after content appears          | One 500ms window after FCP | Pick a high total and see which task durations account for it                  | `naver.sql` and `buckets.sql` in the [Naver samples](/demos/perfetto-sql-chrome-trace/naver.zip)   |
| Search input sometimes takes a while to start processing | One keypress               | Sort by input delay and compare it with the time remaining in the current task | `input.sql` and `work.sql` in the [input samples](/demos/perfetto-sql-chrome-trace/naver-keys.zip) |

For multiple keypresses on one page, change `SELECT n.track_id` in the `keys` part of `input.sql` to `SELECT n.track_id, n.ts AS nav_start`. Add `ROUND((k.pressed - k.nav_start) / 1e6, 3) AS pressed_ms` to the final `SELECT` and append `ORDER BY k.delay_ms DESC`. The first row's `pressed_ms` tells you how far into the navigation to zoom. A `NULL` in `remaining_ms` means no task over 50ms was running at that instant. To check shorter tasks too, replace `t.dur > 50000000` with `t.dur > 0`.

On `key-16.json`, that change replaced `NULL` with 4.587ms. A 10.374ms task was running at the keypress and had 4.587ms left. Input delay was 4.818ms. Had I discarded that recording because it lacked an overlapping long task, I'd have missed that input processing began just 0.231ms after the short task ended.

Each sample contains one page visit. For your own site, change the URL in `nav`. If you visited the same URL more than once, use `inspect.sql` to pick one navigation and restrict inputs to the time that document was active. The same frame ID can persist across documents.

### Check one file before running the query on many

1. **Find your reference event in one trace.** Check the event names with `inventory.sql` and inspect properties with `keys.sql`. If you started recording at the click and missed FCP, record from an earlier point to compare initial paints.
2. **Inspect individual rows before summing.** Print start, end, and counted time side by side. If there were ten keypresses before the join, check that you still have ten. Extra rows may mean multiple tasks matched one input. Missing rows may mean you lost unmatched inputs.
3. **Test a boundary case and a near miss.** Use a trace like `react-4`, where FCP lands during a layout, and one like `key-16`, where a long task ends just before a keypress. Even if AI writes the query, check for yourself which rows should survive each case.
4. **Pick a slow trace and a fast one with the same query.** Keep filenames and offsets from navigation start in the results to find the interval in the Performance panel. Look for calls unique to the slower trace. For calls present in both, compare order and frequency.

### What to do with the results

If input delay is 60ms and the running task has 57ms left, open that task. If only 3ms remain, even removing the whole task leaves most of the delay unexplained. Inspect the timeline between the end of that task and the start of event processing. If processing starts promptly but the character appears late, check when the handler finishes and when the next paint occurs.

My table of contents and Naver's tooltip both read a position right after registering a scroll listener. To bring the first paint forward on my blog, I'd investigate the 82.491ms initial layout first. In Naver's run 12, reading the tooltip position after the keypress triggered 15.676ms of layout, so that call merits a closer look. Similar code led me to different parts of the timeline.

After changing the code, run the query again. For the table of contents, did FCP move earlier? For the search box, did the wait between the keypress and processing get shorter? Keep the original recording and query with the pull request so you can make that comparison. If the trace contains user data, extract only the events and properties you can share.

[^1]: [web.dev, First Contentful Paint](https://web.dev/articles/fcp). FCP marks the first appearance of content such as text or an image. Other parts of the page may still be missing.

[^2]: [Perfetto, Trace Processor](https://perfetto.dev/docs/analysis/trace-processor). I ran the SQL and CLI commands in this post with Trace Processor v60.0.

[^3]: On December 30, 2026, I built [blog revision `ec56d159`](https://github.com/yceffort/blog/commit/ec56d15943d5fbb5aadf3147737590e6aa0a35a3) with Next.js 16.4.5. I ran headless Chrome 159.0.8154.113 with a fresh profile each time on an Apple M1 running macOS 27.2.1. I set the window to 1440×900 and recorded three seconds per run with `--trace-startup`, without CPU or network throttling. [Blog trace excerpts and SQL](/demos/perfetto-sql-chrome-trace/traces.zip)

[^4]: [PerfettoSQL Prelude](https://perfetto.dev/docs/analysis/sql-tables) defines the columns of `slice` and `args`. The Advanced Querying section of the [PerfettoSQL getting started guide](https://perfetto.dev/docs/analysis/perfetto-sql-getting-started) covers the usage and return values of `EXTRACT_ARG()`, `ancestor_slice()`, and `descendant_slice()`.

[^5]: [Chrome DevTools, Forced reflow](https://developer.chrome.com/docs/performance/insights/forced-reflow). I used this to distinguish the code that invalidated layout from the code that requested it by reading an up-to-date coordinate.

[^6]: [W3C, Long Tasks API](https://www.w3.org/TR/longtasks-1/). I used the 50ms threshold to classify Chrome's `RunTask` events. Counts may differ from the `longtask` entries reported to `PerformanceObserver`.

[^7]: I recorded Naver between 7:31 and 7:33 p.m. on December 30, 2026, with the same machine and Chrome settings as the blog. The [Naver excerpts](/demos/perfetto-sql-chrome-trace/naver.zip) contain navigation start, FCP, and main-thread tasks overlapping the analysis window. I checked the SQL results against counts and durations computed directly from the raw JSON.

[^8]: [W3C, Event Timing API](https://www.w3.org/TR/event-timing/). This defines the timestamps `startTime`, `processingStart`, and `processingEnd` and the conditions for recording first input.

[^9]: [Chrome DevTools Protocol, Input.dispatchKeyEvent](https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-dispatchKeyEvent). I sent `keyDown` and `keyUp` in sequence from outside the browser and measured delay from the browser's `keydown` timestamp.

[^10]: [Twenty input recordings and SQL](/demos/perfetto-sql-chrome-trace/naver-keys.zip). Run `work.sql` on the nine files with a value in `remaining_ms` in `input.csv` to compare call sites. I checked line 13, column 129012 of the [nlog2 bundle](https://pm.pstatic.net/resources/js/nlog2.43919399.js) and line 5, column 11690 of the [main bundle](https://pm.pstatic.net/resources/js/main.3d00b444.js) from the experiment.

[^11]: [Perfetto, Cookbook: Using AI with Perfetto](https://perfetto.dev/docs/getting-started/using-ai). This shows how to install a skill for a coding agent and use it to analyze a trace.
