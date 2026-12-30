---
title: '<em>SQL</em>로 크롬 성능 분석하기'
tags:
  - web-performance
  - browser
  - debugging
published: true
date: 2026-12-31 00:52:00
description: '스크롤도 하지 않았는데 목차에서 scrollY를 읽다가 레이아웃이 발생했다. 첫 화면이 그만큼 늦어졌을까? 블로그와 네이버 메인의 성능 기록 20개를 Perfetto SQL로 분석하고 AI가 작성한 쿼리도 검산해 본다.'
art:
  undraw: visual-data
  layout: gridChart
  hue: warm
  tone: light
---

[지난 글](/2026/12/react-websocket-commit-count)을 열고 아무것도 하지 않았다. 그런데 크롬의 성능 기록을 보니 목차에서 스크롤 위치를 읽는 코드가 실행됐고, 거기서 레이아웃이 발생했다.

스크롤도 하지 않았는데 왜 이 코드가 실행됐을까? 이건 소스를 열어 보니 금방 알 수 있었다. 목차를 처음 띄울 때도 스크롤 진행률을 한 번 계산하고 있었다. 그럼 이 코드를 빼면 첫 화면이 빨리 뜰까?

첫 번째 녹화에서 이 코드가 레이아웃을 요청한 시각은 첫 콘텐츠가 화면에 나타난 시점(First Contentful Paint, FCP)보다 16.778ms 뒤였다.[^1] 여기까지만 봤다면 첫 화면과는 상관없는 일로 넘겼을 것이다. 그런데 같은 글을 다섯 번 열어 보니 한 번은 레이아웃이 끝나기 전에 FCP가 찍혔다.

이 한 번을 어떻게 셀지부터 정해야 했다. 그래서 [Perfetto](https://perfetto.dev/)에 크롬 성능 기록을 열고 SQL을 써 봤다.

## Table of Contents

## Performance 탭에서 SQL로 넘어가는 시점

[Chrome DevTools의 Performance 탭](https://developer.chrome.com/docs/devtools/performance/reference)에서 긴 작업 하나를 찾았다. 그 안에서 어느 함수가 시간을 많이 썼는지 궁금하다면 구간을 드래그하고 Bottom-up을 열면 된다. 여기까지는 SQL을 쓸 일이 없다.

그런데 그 함수가 실행될 때마다 화면이 늦게 뜬 걸까? 이걸 알아보려면 일단 다른 녹화에서 같은 함수를 찾아야 한다. 다음에는 그 함수가 실행된 시각과 FCP를 비교해야 한다. 함수가 여러 번 실행됐다면 각각 비교해야 하고, 한 번도 실행되지 않은 녹화도 따로 챙겨야 한다.

**Performance 탭에서 두 번째 파일을 열고 첫 번째 파일에서 했던 일을 그대로 반복하고 있다면 그때 SQL을 써 볼 만하다.** 파일이 하나여도 마찬가지다. 키 입력이 30번 있었다면 입력할 때마다 그 순간 메인 스레드가 무슨 일을 하고 있었는지 30번 찾아야 한다.

[Perfetto](https://perfetto.dev/)의 Trace Processor는 크롬이 기록한 이벤트를 SQL로 조회할 수 있게 해 준다. 따로 데이터베이스를 설치하거나 데이터를 넣을 필요는 없다.[^2] 이 글에서 SQL로 옮긴 일은 크게 세 가지다.

| Performance 탭에서 하던 일                                  | SQL로 옮기면                                         | 이 글에서 해 볼 일                                      |
| ----------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------- |
| 막대 두 개의 위치를 비교한다                                | 두 이벤트를 같은 탐색 ID로 연결하고 시작 시각을 뺀다 | 페이지 이동을 시작하고 얼마 뒤에 첫 콘텐츠가 보였나?    |
| 구간을 드래그하고 그 안의 작업 시간을 읽는다                | 구간에 걸친 작업을 찾아 겹친 길이만 더한다           | 문서가 바뀌고 FCP까지 레이아웃에 얼마나 썼나?           |
| 키를 누른 시각에 수직선을 긋고 그 선을 지나는 막대를 찾는다 | 작업의 시작과 끝 사이에 입력 시각이 있는지 검사한다  | 입력이 들어왔을 때 진행 중이던 작업은 얼마 뒤에 끝났나? |

이렇게 구한 숫자를 파일별로 늘어놓으면 어느 녹화의 어디를 다시 열어 볼지 고를 수 있다. 이 글에서는 내 블로그에서 첫 화면을 그릴 때까지의 시간을 재고, 네이버에서는 첫 화면이 뜬 다음 검색창에 글자를 입력해 본다.

## 타임라인의 막대 하나가 한 행이다

[예제 파일과 SQL 내려받기](/demos/perfetto-sql-chrome-trace/traces.zip)

압축을 풀면 `samples` 디렉터리에 홈을 열어 본 기록 5개(`home`)와 글을 열어 본 기록 5개(`react`)가 있다.[^3] 우선 두 파일만 있으면 된다. `react-1.json`으로 쿼리를 만들고, FCP에 걸친 레이아웃이 있는 `react-4.json`으로 계산이 맞는지 확인한다.

1. [Perfetto UI](https://ui.perfetto.dev/)에서 Open trace file을 눌러 `samples/react-1.json`을 연다.
2. Query (SQL)에 아래 쿼리를 붙여 넣는다. 압축 파일의 `inventory.sql`과 같다.
3. Cmd+Enter(윈도우에서는 Ctrl+Enter)를 누른다. 결과에 `Layout`이 9개 나오면 된다.

예제에는 블로그를 연 렌더러의 메인 스레드에서 이 글에 필요한 이벤트만 남겼다. 시작 시각과 소요 시간은 그대로 뒀다. 직접 녹화한 파일에서는 다른 스레드의 작업도 함께 보인다.

Performance 탭에서 본 `Layout` 막대 하나를 Perfetto에서 찾으면 `slice` 테이블의 한 행이다. `name`은 막대 이름, `ts`는 시작 시각, `dur`는 가로 길이에 해당한다. Perfetto에서는 시간이 나노초 단위라서 100만으로 나누면 밀리초가 된다.[^4]

### 내 파일에는 어떤 이벤트가 있을까

처음 보는 파일에서는 `inventory.sql`로 이름마다 몇 행이 있는지부터 확인한다. [PerfettoSQL](https://perfetto.dev/docs/analysis/perfetto-sql-getting-started)에서 `COUNT(*) FILTER (WHERE ...)`를 쓰면 전체를 세면서 조건에 맞는 행만 따로 셀 수 있다.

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

예제에서는 `Layout`이 9개, `Paint`가 30개, `RunTask`가 840개다. 모두 트랙 하나에 있고 끝 시각을 알 수 없는 행(`dur < 0`)은 없다. 같은 녹화의 원본에서는 `Layout`이 트랙 2개에 17개, `RunTask`는 트랙 67개에 11,576개다. 그중 13개는 끝 시각이 없어 시간을 합할 때 제외해야 한다. 시점만 표시하는 이벤트는 `dur = 0`이므로 이 조건에 걸리지 않는다.

이번에는 9개 중 어느 것이 첫 콘텐츠가 보이기 전에 실행됐는지 시간순으로 펼쳐 봤다. 예제의 `first.sql`이다.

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

![Perfetto의 Query (SQL)에서 react-1.json에 first.sql을 실행한 화면. 10행 중 6번째가 firstContentfulPaint다.](./images/perfetto-sql/first.png)

결과 10행 중 여섯 번째가 `firstContentfulPaint`다. 쿼리에서 `ORDER BY s.ts`로 시작 시각순으로 정렬했으니 그 위의 다섯 행이 모두 FCP 전에 시작한 레이아웃이다.

여섯 행만 옮겼다. `ms`는 각 작업에 걸린 시간이다.

| name                 |     ms | frame  | dirty |
| -------------------- | -----: | ------ | ----: |
| Layout               |  0.115 | 79398E |     3 |
| Layout               |  0.048 | 43D9CE |     3 |
| Layout               | 79.992 | 79398E |  1861 |
| Layout               |  0.020 | B74616 |     3 |
| Layout               |  0.024 | 43D9CE |     2 |
| firstContentfulPaint |      0 | 79398E |  NULL |

`firstContentfulPaint`의 `ms`가 0인 것은 시점을 기록한 이벤트라서 그렇다. 페이지가 열리고 몇 ms 뒤에 그려졌는지는 이 행의 `ts`에서 탐색을 시작한 시각을 빼야 한다.

나머지 두 열은 크롬이 막대마다 따로 기록한 값이다. [`EXTRACT_ARG()`](https://perfetto.dev/docs/analysis/perfetto-sql-getting-started)에 그 행의 속성 묶음 번호(`arg_set_id`)와 키를 넘기면 값 하나를 꺼낼 수 있다. `Layout`에는 프레임 ID가 `args.beginData.frame`에, FCP에는 `args.frame`에 있어서 `COALESCE`로 둘 중 값이 있는 것을 골랐다. `dirty`는 레이아웃을 다시 계산해야 한다고 표시된 레이아웃 객체 수다. DOM 노드 개수와 일대일로 대응하지는 않는다.

여기서 프레임은 초당 60프레임이라고 할 때의 프레임과 다르다. 예를 들어 한 페이지 안에 [`iframe`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)으로 다른 문서를 넣으면 그 문서에도 별도의 프레임 ID가 붙는다. 다만 ID가 다르다는 이유만으로 나머지가 전부 iframe이라고 볼 수는 없다. 표에서는 앞 6자리만 표시했다. 79.992ms가 걸린 행과 FCP의 프레임 ID가 같다.

### `args.beginData.frame`이라는 이름은 어디서 알았을까

크롬이 JSON에 기록한 속성은 이벤트마다 다르다. 처음부터 키 이름을 외울 필요는 없다. 가장 긴 레이아웃 하나를 골라 `keys.sql`로 속성을 전부 꺼내면 된다.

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

이 발췌본에서는 `args.beginData.frame`, `args.beginData.dirtyObjects`, `args.beginData.totalObjects`가 나온다. 뒤의 두 값은 모두 1,861이다. `display_value`는 사람이 확인하기 좋은 문자열이고, 숫자끼리 비교하려면 앞에서 쓴 `EXTRACT_ARG()`로 원래 타입의 값을 꺼낼 수 있다.

여기서 `args`를 조인한 채로 시간을 더하면 어떻게 될까. 아래 `join.sql`은 일부러 잘못 더한 예다.

```sql
SELECT COUNT(*) AS rows_after_join, COUNT(DISTINCT s.id) AS layouts,
       ROUND(SUM(s.dur) / 1e6, 3) AS ms
FROM slice s JOIN args a USING (arg_set_id)
WHERE s.name = 'Layout' AND s.dur >= 0
```

레이아웃은 9개인데 31행이 나왔고 합계는 253.631ms가 됐다. 속성이 3개인 레이아웃 8개와 호출 스택 정보가 4개 더 붙은 레이아웃 하나가 있어서 8 × 3 + 7 = 31이다. `COUNT(DISTINCT s.id)`로 개수는 복구했지만 합계는 여전히 틀렸다. `SUM(DISTINCT s.dur)`로 고치면 우연히 길이가 같은 작업 두 개를 한 번만 더하게 된다.

이 파일의 레이아웃 전체 시간은 `JOIN args a USING (arg_set_id)`를 지우고 실행한 82.305ms다. 한 행이 작업 하나여야 한다면 속성 하나를 열로 꺼내거나, 속성으로 거른 슬라이스 번호를 중복 없이 모아 원래 테이블에 조인하면 된다.

## 같은 스레드에서 다른 문서를 구별하려면

그렇다면 FCP에서 거꾸로 올라가 가장 가까운 `navigationStart`를 찾으면 될까. 같은 파일에서 탐색 시작과 FCP만 시간순으로 나열해 봤다.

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

`slice`가 놓인 트랙(`thread_track`)을 거쳐 스레드(`thread`)를 찾았다. 5행이 모두 같은 렌더러 메인 스레드(`CrRendererMain`)에 있다. `utid`는 Perfetto가 녹화 파일 안에서 스레드를 구별하려고 붙인 번호다.

| 이벤트               | URL          | 탐색 ID | 프레임 ID |
| -------------------- | ------------ | ------- | --------- |
| navigationStart      | 지난 글 주소 | B37989  | 79398E    |
| navigationStart      | 빈 문자열    | F3C47D  | 79398E    |
| navigationStart      | 빈 문자열    | EACA7C  | B74616    |
| navigationStart      | 빈 문자열    | DDB211  | 43D9CE    |
| firstContentfulPaint | NULL         | B37989  | 79398E    |

시간상 가장 가까운 것은 네 번째 행이다. 프레임 ID까지 맞춰도 두 번째 행이 나온다. FCP에 적힌 탐색 ID(`navigationId`)를 비교해야 첫 번째 행을 고를 수 있다.

반대로 `Layout`에는 이 탐색 ID가 없다. 그래서 먼저 탐색 ID로 시작과 끝을 짝짓고, 그 사이에 같은 트랙에서 일어난 레이아웃 중 프레임 ID가 일치하는 것만 골랐다. 이 조건으로 첫 표에 돌아가면 첫 번째와 세 번째 행이 남는다. 합계는 80.107ms다.

두 번 중 0.115ms짜리 레이아웃이 마음에 걸린다. 위의 탐색 기록을 보면 같은 프레임에서 서로 다른 탐색이 시작됐다. 브라우저 탭에서 다른 주소로 이동한다고 탭이 바뀌지 않듯이, 프레임도 그대로 둔 채 문서만 바뀔 수 있다. 그렇다면 0.115ms짜리 작업이 시작됐을 때 이 프레임에는 어떤 문서가 열려 있었을까?

## 같은 프레임에서 글이 열리기 전에 한 일

크롬이 새 문서로 전환하는 시점에 기록하는 `CommitLoad`를 사이에 넣어 봤다. 아래 쿼리는 파일에 블로그 URL로 시작한 탐색이 하나뿐이라는 전제에서, 그 프레임의 이벤트를 탐색 시작 시각 기준으로 나열한다.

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

| 이벤트               | 탐색 시작 후(ms) | 소요 시간(ms) |
| -------------------- | ---------------: | ------------: |
| Layout               |           75.831 |         0.115 |
| CommitLoad           |          158.027 |         0.011 |
| Layout               |          198.357 |        79.992 |
| firstContentfulPaint |          348.261 |             0 |

0.115ms짜리 레이아웃은 이 글로 전환하기 약 82ms 전에 끝났다. 원본에서 이 작업 직전의 `ParseHTML`을 확인하니 URL이 비어 있었다. 글 주소가 기록된 `ParseHTML`은 탐색 시작 후 161.01ms에야 처음 나온다. 예제에서는 `ParseHTML`을 제외했지만 `CommitLoad`만으로도 두 레이아웃을 구분할 수 있다.

같은 파일에서 질문을 조금씩 바꿔 가며 센 결과다. 세 줄 모두 탐색 시작부터 FCP까지 같은 메인 스레드를 봤다.

| 어디서 일어난 레이아웃을 셌나 | 횟수 | 합계(ms) |
| ----------------------------- | ---: | -------: |
| 메인 스레드의 모든 프레임     |    5 |   80.199 |
| 그중 FCP가 찍힌 프레임        |    2 |   80.107 |
| 그중 글로 문서가 바뀐 뒤      |    1 |   79.992 |

메인 스레드가 레이아웃에 쓴 시간이 궁금하다면 다른 프레임의 레이아웃도 포함해야 한다. 여기서는 글을 띄우면서 목차가 차지한 시간을 비교하려고 하니 마지막 줄을 기준으로 삼았다.

## FCP에 걸친 레이아웃은 얼마나 더해야 할까

네 번째로 글을 연 `react-4.json`에서는 FCP가 탐색 시작 후 371.925ms에 찍혔다. 그 직전인 370.196ms에 시작한 레이아웃은 1.825ms 동안 실행돼 372.021ms에 끝났다.

```text
370.196ms                 371.925ms   372.021ms
Layout 시작                    FCP     Layout 끝
|--------- 1.729ms -----------| 0.096ms |
```

시작 시각만 보고 더하면 FCP 이후의 0.096ms가 들어간다. 끝난 시각까지 FCP 이전이어야 한다고 조건을 걸면 앞의 1.729ms도 빠진다. 나는 FCP까지 메인 스레드에서 레이아웃을 한 시간이 궁금했으므로 이 작업을 한 번으로 세고 1.729ms만 더했다. 이 레이아웃이 첫 화면을 그리는 데 필요했는지는 별개다. FCP와 시간이 겹친다는 사실만으로는 어느 화면에 쓰인 결과인지 알 수 없다.

두 구간이 겹치는 길이는 끝 시각 중 이른 값에서 시작 시각 중 늦은 값을 빼면 된다. 여기에 프레임과 탐색 ID, 문서 전환 조건을 합친 것이 아래 `layout.sql`이다.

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

결과를 읽을 때는 두 열의 기준 시각이 다르다는 점에 주의해야 한다. `fcp_ms`는 주소로 이동하기 시작한 순간(`navigationStart`)부터 잰다. `layout_ms`는 그 주소의 문서로 바뀐 순간(`CommitLoad`)부터 더한다. 두 계산 모두 FCP에서 멈춘다.

1. `nav`에서 블로그 주소로 이동한 기록을 고른다. 하위 프레임에서도 같은 사이트를 열 수 있어 `isOutermostMainFrame`으로 최상위 프레임만 남겼다.
2. `windowed`에서 프레임과 URL로 문서 전환 시각을 찾고, 탐색 ID로 FCP를 찾는다. 여기까지 실행하려면 마지막 `SELECT w.url`부터 끝까지를 `SELECT * FROM windowed`로 바꾸면 된다. 예제처럼 한 번만 이동한 파일이라면 한 행이 나와야 한다. 리다이렉트가 있거나 같은 주소를 여러 번 열었다면 이 단계에서 짝이 제대로 맞았는지 확인한다.
3. 마지막으로 레이아웃마다 구간 안에 들어온 시간만 구한다. `MIN`에 인자를 두 개 넘기면 그 행에서 이른 시각을 고른다. 이렇게 구한 길이를 전부 더한 값이 `layout_ms`, 그중 가장 긴 값이 `longest_ms`다.

여기서 **결과가 0행인 경우와 한 행에 레이아웃이 0번이라고 나온 경우**를 구별할 수 있다. FCP를 찾지 못하면 두 번째 단계의 `JOIN`에서 탐색 자체가 빠진다. 반면 마지막 단계의 `LEFT JOIN`은 레이아웃이 없어도 탐색을 남긴다. 이때 `COUNT(*)`는 남은 한 행을 세지만 `COUNT(s.id)`는 값이 있는 레이아웃 번호만 세므로 0이다.

이 쿼리는 레이아웃끼리 시간이 겹치면 그만큼 중복해서 더한다. 예제 10개에서는 같은 스레드의 `Layout`끼리 겹치지 않는 것을 확인했다. 이벤트 이름을 여럿 넣으면 이야기가 달라진다.

### 84.304ms를 한 행씩 검산하기

`react-4.json`에 `layout.sql`을 실행하면 3번에 84.304ms가 나온다. 마지막 레이아웃이 FCP에 걸렸다는 걸 모르고 있었다면 이 합계가 맞는지 어떻게 확인할 수 있을까.

이럴 때는 한 번에 한 행씩 볼 수 있게 집계를 풀어 쓴다. `layout.sql`에서 `windowed`까지 그대로 두고 마지막 `SELECT`부터 아래와 같이 바꿨다. 예제의 `rows.sql`에는 앞부분도 포함돼 있다.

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

이번에는 시간 조건을 조인에서 뺐다. 그러면 같은 프레임에서 일어난 레이아웃은 구간 밖에 있어도 눈으로 확인할 수 있다. 두 구간이 겹치지 않을 때는 끝 시각에서 시작 시각을 뺀 값이 음수가 되므로 `MAX(0, ...)`으로 0을 남겼다.

![react-4.json에서 rows.sql을 실행한 결과. 네 번째 행의 full_ms는 1.825이고 counted_ms는 1.729다.](./images/perfetto-sql/rows.png)

왼쪽의 시작 시각 순으로 읽으면 첫 행은 문서 전환 전이라 0이고, 마지막 두 행은 FCP 뒤라 0이다. 가운데 3개가 남는다.

| 시작(ms) |  끝(ms) | 전체 길이(ms) | 더한 시간(ms) |
| -------: | ------: | ------------: | ------------: |
|  204.360 | 286.851 |        82.491 |        82.491 |
|  352.570 | 352.654 |         0.084 |         0.084 |
|  370.196 | 372.021 |         1.825 |         1.729 |

마지막 행에서만 전체 길이와 더한 시간이 다르다. 끝 시각 372.021ms 대신 FCP인 371.925ms에서 시작 시각 370.196ms를 뺐기 때문이다. 오른쪽 열을 더하면 82.491 + 0.084 + 1.729 = 84.304ms다.

여기서 합계만 검산하면 놓치기 쉬운 게 하나 있다. `rows.sql` 결과에 `SUM(counted_ms)`와 `COUNT(*)`를 함께 쓰면 84.304ms에 **6번**이 나온다. 0을 더해도 합계는 그대로지만 행은 하나씩 세기 때문이다. 이 파일에서 `COUNT(*) FILTER (WHERE counted_ms > 0)`로 세면 3번이다. `layout.sql`에서는 애초에 구간 밖의 행을 조인에서 제외했으므로 `COUNT(s.id)`로 같은 값을 얻는다.

다른 파일에서도 이렇게 횟수와 합계를 각각 대조할 수 있다. 각 행을 반올림하고 더한 값은 합계를 한 번만 반올림한 값과 다를 수 있다. 차이가 작다면 반올림을 빼고 나노초 단위로 비교하는 편이 좋다.

## 102ms짜리 작업 안에서 80ms를 쓴 곳

`react-1.json`으로 돌아가 가장 긴 `Layout`을 감싸는 막대를 찾았다. [`ancestor_slice()`](https://perfetto.dev/docs/analysis/perfetto-sql-getting-started)는 슬라이스 번호를 받으면 그 위의 조상 슬라이스를 한 행씩 돌려준다. 여기서는 메인 스레드 하나만 남긴 예제 파일에서 가장 긴 레이아웃을 골랐다.

```sql
SELECT a.name, ROUND(a.dur / 1e6, 3) AS ms
FROM ancestor_slice((
  SELECT id FROM slice
  WHERE name = 'Layout'
  ORDER BY dur DESC LIMIT 1
)) a
ORDER BY a.depth
```

`RunTask`가 102.165ms, 그 안의 `ThreadControllerImpl::RunTask`가 102.147ms였다. 두 값에 레이아웃 79.992ms까지 더하면 284ms가 넘는다. 실제로는 약 102ms짜리 작업 하나다.

그렇다면 나머지 22ms에는 무슨 일을 했을까. 이번에는 [`descendant_slice()`](https://perfetto.dev/docs/analysis/perfetto-sql-getting-started)로 그 작업 안의 막대를 꺼냈다.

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

예제에서 깊이(`depth`)가 2인 행만 옮기면 다음과 같다. 깊이는 중간에 어떤 이벤트를 남겼는지에 따라 달라지므로 원본에서 같은 숫자로 필터링하면 안 된다.

| 작업             | 시간(ms) |
| ---------------- | -------: |
| UpdateLayoutTree |    7.989 |
| Layout           |   79.992 |
| UpdateLayoutTree |    0.102 |
| Layout           |    0.020 |
| PrePaint         |    7.136 |
| Paint            |    5.887 |

스타일을 다시 계산하는 `UpdateLayoutTree`와 화면을 그릴 준비를 하는 `PrePaint`, 그리기 명령을 기록하는 `Paint`까지 확인할 수 있다. 쿼리 결과를 보면 첫 번째 `UpdateLayoutTree` 아래에도 0.048ms짜리 `Layout`이 있다. 이 글 맨 앞 표의 두 번째 행이다. 스타일 계산과 레이아웃에 쓴 시간을 구하려고 `WHERE name IN ('UpdateLayoutTree', 'Layout')`으로 모아 더했다면 이 0.048ms를 두 번 더했을 것이다.

이름을 하나만 골라도 같은 일이 생긴다. 위 쿼리의 결과에는 5.887ms짜리 `Paint` 안에 더 작은 `Paint`가 두 개 있다. 그렇다면 이 파일 전체에서 페인트에 쓴 시간을 구할 때는 어떻게 해야 할까.

```sql
SELECT COUNT(*) AS paints, ROUND(SUM(s.dur) / 1e6, 3) AS total_ms,
       ROUND(SUM(s.dur) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM ancestor_slice(s.id) a WHERE a.name = 'Paint'
       )) / 1e6, 3) AS outer_ms
FROM slice s
WHERE s.name = 'Paint' AND s.dur >= 0
```

![react-1.json에서 paint.sql을 실행해 같은 트랙의 Paint 30개를 합산한 결과. 전체 합은 10.727ms이고 바깥쪽 Paint만 더하면 7.81ms다.](./images/perfetto-sql/paint.png)

`react-1.json`에서 `Paint` 30개를 그대로 더하면 10.727ms다. 조상 중에 또 다른 `Paint`가 있는 행을 빼면 7.810ms가 남는다. 같은 메인 스레드에서 시간을 37%나 더 센 것이다. `home-1.json`에서도 4.374ms가 3.241ms로 줄었다. 이 방법은 같은 트랙에서 막대가 포개질 때 쓸 수 있다. 다른 스레드에서 동시에 진행한 작업까지 합치려면 조상 관계만으로는 겹치는 구간을 찾을 수 없다.

## 목차에서 스크롤 위치를 읽은 시각 찾기

조상 슬라이스를 따라가도 앞의 79.992ms짜리 레이아웃에서는 자바스크립트 함수가 나오지 않았다. 이번에는 녹화 전체에서 크롬이 `Layout`에 호출 스택을 남긴 경우를 찾았다. 예제에는 스택 맨 위의 함수 이름, 파일, 행과 열만 남겼다.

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

`react-1.json`에서 가장 긴 행의 함수 이름과 URL은 모두 `NULL`이다. 그다음으로 긴 1.679ms짜리 행에는 함수 `e`와 `31mgo2y7eqhai.js`의 1행 6885열이 찍혔다. 앞의 `commit.sql` 결과에서 이 작업의 시작은 365.039ms다. FCP보다 16.778ms 늦어서 첫 화면 집계에 들어가지 않았다.

측정한 빌드의 1행 6885열에는 `window.scrollY`의 `scrollY`가 있었다. 이어서 문서 높이에서 화면 높이를 빼고 스크롤 진행률을 계산한다. 이 순서대로 코드를 찾으니 [목차 컴포넌트의 `update` 함수](https://github.com/yceffort/blog/blob/ec56d15943d5fbb5aadf3147737590e6aa0a35a3/packages/shared/src/components/FloatingToc.tsx#L144-L158)가 나왔다.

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

여기서 `update`를 호출하는 경로는 두 가지다. 스크롤할 때는 브라우저가 이벤트 리스너를 호출한다. 처음 목차가 뜰 때는 `useEffect` 안에서 리스너를 등록하자마자 `update()`를 직접 호출한다. 그래서 스크롤을 한 번도 하지 않은 녹화에도 이 코드가 찍혔다.

[`scrollY`](https://developer.mozilla.org/en-US/docs/Web/API/Window/scrollY)를 읽는 위치를 찾았다고 이 함수가 레이아웃을 무효화한 것까지 알 수는 없다. 강제 동기 레이아웃을 조사한다면 값을 읽기 전에 어떤 코드가 스타일이나 DOM을 바꿨는지도 확인해야 한다.[^5] 스택이 없는 행도 마찬가지다. 녹화 설정에 따라 스택이 빠질 수 있으므로 `NULL`만 보고 자바스크립트와 무관하다고 판단하지는 않는다.

### 목차에서 요청한 레이아웃은 매번 FCP 뒤에 시작했을까

처음에 남겨 둔 질문으로 돌아가면 이제 함수 이름 `e` 대신 파일명과 행, 열로 녹화 5개에서 같은 위치를 찾을 수 있다. 이 빌드에서만 쓸 수 있는 조건이다. 새로 빌드했다면 번들 파일명이나 코드 위치가 달라질 수 있어서 `stack.sql`로 다시 확인해야 한다.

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

예제의 글 파일에는 트랙마다 FCP가 하나뿐이어서 위와 같이 연결했다. `from_fcp_ms`는 레이아웃 시작 시각에서 FCP를 뺀 값이다. 음수면 첫 콘텐츠가 보이기 전에 시작했다.

| 파일    | FCP 기준 시작(ms) | 레이아웃 시간(ms) |
| ------- | ----------------: | ----------------: |
| react-1 |            16.778 |             1.679 |
| react-2 |            20.155 |             1.639 |
| react-3 |             2.394 |             1.746 |
| react-4 |            -1.729 |             1.825 |
| react-5 |            10.913 |             1.859 |

다섯 줄 중 음수는 하나다. `react-4`의 -1.729ms와 1.825ms는 앞에서 `rows.sql`로 검산한 숫자다. FCP를 사이에 두고 앞뒤로 잘랐던 그 레이아웃이 목차의 스크롤 위치를 읽을 때 발생했다.

그렇다면 목차부터 고치는 게 좋을까. 네 번째 녹화에서 문서 전환부터 FCP까지 레이아웃에 쓴 84.304ms 중 목차에서 `scrollY`를 읽을 때 겹친 시간은 1.729ms(2.05%)였다. 새 문서의 첫 레이아웃 한 번에 82.491ms(97.85%)를 썼다.

**1.729ms는 이 코드를 지웠을 때 아낄 수 있는 시간일까?** 스크롤 위치를 읽지 않더라도 크롬이 다음 화면을 그리기 위해 같은 레이아웃을 나중에 할 수 있다. 실제로 얼마나 달라지는지 알려면 목차가 차지하는 공간은 유지한 채 최초 `update()` 호출만 생략하고 FCP를 다시 재야 한다. 이번 측정에서는 이 코드를 바꾸지 않았다.

## 같은 쿼리를 10번 실행하기

[Trace Processor CLI](https://perfetto.dev/docs/analysis/trace-processor)를 쓰면 매번 파일을 열고 쿼리를 붙여 넣지 않아도 된다. 예제 압축을 푼 디렉터리에서 다음 명령을 실행했다.

```bash
curl -fsSL https://get.perfetto.dev/trace_processor -o trace_processor
for file in samples/*.json; do
  echo "$file"
  python3 trace_processor query -f layout.sql "$file"
done
```

홈과 글을 각각 5번 열었을 때의 결과다. 표에서는 URL과 탐색 ID를 생략했다. 시간 단위는 ms이고, 레이아웃은 최상위 프레임에서 문서 전환부터 FCP까지의 구간과 일부라도 겹친 것만 셌다.

| 파일    |     FCP | 횟수 | 레이아웃 합계 | 가장 긴 레이아웃 |
| ------- | ------: | ---: | ------------: | ---------------: |
| home-1  | 672.111 |    4 |        41.532 |           41.246 |
| home-2  | 299.957 |    2 |         40.74 |           40.675 |
| home-3  | 298.868 |    2 |        42.225 |           42.118 |
| home-4  | 322.918 |    2 |        42.858 |            42.78 |
| home-5  | 320.192 |    2 |        44.049 |           43.989 |
| react-1 | 348.261 |    1 |        79.992 |           79.992 |
| react-2 | 354.924 |    1 |        79.958 |           79.958 |
| react-3 | 334.582 |    2 |        80.197 |           80.115 |
| react-4 | 371.925 |    3 |        84.304 |           82.491 |
| react-5 | 362.095 |    2 |         88.32 |           88.244 |

5번의 중앙값을 구하면 홈과 글 모두 레이아웃은 2번이었다. 합계는 홈이 42.225ms, 글이 80.197ms였다. 글에서 가장 짧게 걸린 회차(79.958ms)도 홈에서 가장 오래 걸린 회차(44.049ms)보다 길었다.

### 레이아웃에 쓴 시간은 1ms도 차이 나지 않는데 FCP가 372ms 늦었다

그런데 FCP가 가장 늦은 파일은 홈을 처음 연 `home-1.json`이다. FCP는 672.111ms로 두 번째 홈의 299.957ms보다 372ms가량 늦었다. 두 번의 레이아웃 합계는 41.532ms와 40.740ms로 차이가 1ms도 안 된다. 중앙값만 봤다면 놓쳤을 만한 차이다.

앞에서 쓴 `commit.sql`을 `home-1.json`에 실행해 보니 한 레이아웃이 361.952ms에 끝나고 다음 레이아웃이 665.462ms에 시작한다. 303.510ms 동안 메인 스레드가 다른 일로 바빴을까. 이번에는 방금 구한 두 시각을 나노초로 바꾸고, 그 사이에 걸친 `RunTask`의 시간만 더했다. 메인 스레드 하나만 남긴 `home-1.json`에 실행한 쿼리다.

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

작업은 163개였는데 합해도 33.897ms였다. 이 구간 대부분을 긴 자바스크립트 작업 하나가 차지했을 가능성은 낮아 보인다. 그렇다고 나머지 시간이 네트워크를 기다린 시간인지, 화면을 그릴 차례를 기다린 시간인지는 여기서 구분할 수 없다. 그걸 확인하려면 원본에서 네트워크 요청과 다른 스레드의 작업도 같은 시간대에 놓고 봐야 한다.

## 메인 스레드가 그리기를 끝내면 바로 보일까

메인 스레드의 기록만으로 한 가지는 더 좁혀 볼 수 있다. [크롬의 렌더링 과정](https://developer.chrome.com/docs/chromium/renderingng-architecture)에서 `Commit`은 메인 스레드가 합성에 필요한 상태를 컴포지터에 전달하는 단계다. 앞에서 문서 전환을 찾을 때 쓴 `CommitLoad`와는 이름만 비슷하다. 메인 스레드가 전달을 끝낸 시각과 실제 첫 콘텐츠가 보인 시각 사이에 얼마나 차이가 날까.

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

홈 녹화 5개에 `phases.sql`을 실행했다. 표에는 첫 `Paint`의 시작 시각과 첫 `Commit`의 종료 시각을 옮겼다. `Paint`는 프레임 ID까지 확인했다. 이 녹화의 `Commit`에는 프레임 ID가 없어 같은 트랙에서 탐색 시작 뒤 처음 나온 행을 골랐다. 여러 문서가 한 트랙을 쓰면 이 조건만으로는 어느 문서의 작업인지 구별하기 어렵다. `MarkLoad`는 크롬이 문서의 [`load` 이벤트](https://developer.mozilla.org/en-US/docs/Web/API/Window/load_event)를 기록한 시점이다. 단위는 모두 탐색 시작 후 ms다.

| 파일   | 첫 Paint 시작 | 첫 Commit 종료 | MarkLoad |     FCP | 첫 Commit 종료부터 FCP까지 |
| ------ | ------------: | -------------: | -------: | ------: | -------------------------: |
| home-1 |       312.595 |        316.802 |  664.981 | 672.111 |                    355.309 |
| home-2 |       239.140 |        242.774 |  274.786 | 299.957 |                     57.183 |
| home-3 |       234.282 |        237.923 |  271.113 | 298.868 |                     60.945 |
| home-4 |       253.267 |        257.075 |  288.744 | 322.918 |                     65.843 |
| home-5 |       249.688 |        253.358 |  286.753 | 320.192 |                     66.834 |

홈을 처음 열었을 때 크롬은 312.595ms에 그리기 명령을 기록하기 시작했지만, 첫 콘텐츠가 보인 시각은 672.111ms였다. Performance 탭에서 첫 `Paint` 막대의 왼쪽 끝을 읽으면 FCP보다 359.516ms 이른 시각을 얻게 된다.

첫 두 파일에서 FCP는 372.154ms 차이가 났다. 첫 `Commit`이 끝났을 때까지 벌어진 차이는 74.028ms였다. 나머지 298.126ms는 첫 `Commit`이 끝나고 FCP가 찍힐 때까지의 구간에서 벌어졌다.

여기서 355.309ms를 GPU가 첫 화면을 그리는 데 쓴 시간으로 해석하면 안 된다. `home-1`에는 FCP 전에 `Commit`이 6번 나온다. 이 쿼리에서는 그중 몇 번째 결과가 처음으로 화면에 보였는지 연결하지 않았다. `MarkLoad`가 FCP보다 7.130ms 앞섰다는 사실로 로드가 끝날 때까지 크롬이 페인트를 미뤘다고 결론 내릴 수도 없다.

다시 Performance 탭을 연다면 `home-1`에서 316.802ms부터 672.111ms까지를 선택할 것이다. 그 구간에서 메인 스레드가 넘긴 프레임 중 어느 것이 화면에 표시됐는지, 그때까지 기다린 자원이 있었는지를 원본에서 확인해야 한다. 녹화 10개 중 어떤 파일의 어느 구간을 확대할지 고르는 데 SQL이 꽤 유용했다.

## 네이버 첫 화면이 보인 뒤 0.5초 동안 크롬은 뭘 했을까?

지금까지 쿼리에서 FCP는 시간을 더하다가 멈추는 지점이었다. 이번에는 거기서부터 재 보기로 했다. [네이버](https://www.naver.com/)에 들어가자마자 검색어를 입력하려고 한다. 첫 콘텐츠가 보인 시점에 메인 스레드에는 일이 얼마나 남아 있을까?

[네이버 녹화 발췌본과 SQL 내려받기](/demos/perfetto-sql-chrome-trace/naver.zip)

압축을 풀고 Perfetto에서 `samples/naver-2.json`을 열어 `naver.sql`을 실행해 보자. 이 파일에서 50ms 넘게 걸린 작업만 찾으면 FCP 직후 500ms 동안 딱 하나가 나온다. 54.467ms짜리다.[^6] 그럼 나머지 445.533ms 동안 메인 스레드는 한가했을까?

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

`windows`에서 탐색 시작부터 FCP까지를 한 행으로, FCP부터 500ms 뒤까지를 또 한 행으로 만들었다. 앞에서 블로그 홈의 303.510ms를 조사할 때는 시작과 끝을 직접 입력했다. 이제 `UNION ALL`로 두 구간을 이어 붙였으니 파일마다 시각을 찾아 바꿀 필요가 없다. 양쪽에 걸친 작업은 두 행에 모두 연결하되 각 구간에 들어오는 시간만 더한다.

`after` 행의 `busy_ms`를 보면 500ms 중 407.978ms에 메인 스레드에서 `RunTask`가 실행 중이었다. 긴 작업 하나를 빼도 353.511ms가 남는다. 나머지 2,208개는 대체 몇 ms짜리 작업이었을까?

`naver.sql`에서 마지막 `SELECT phase`부터 아래와 같이 바꿨다. 전체 쿼리는 `buckets.sql`에 있다.

```sql
SELECT CASE WHEN dur < 1000000 THEN 'A'
            WHEN dur <= 50000000 THEN 'B'
            ELSE 'C' END AS bucket,
       COUNT(*) AS tasks,
       ROUND(SUM(overlap_ns) / 1e6, 3) AS busy_ms
FROM tasks WHERE phase = 'after'
GROUP BY bucket ORDER BY bucket
```

| 구분 | 작업 하나의 전체 길이 |  횟수 | 500ms 안에서 쓴 시간(ms) |
| ---- | --------------------- | ----: | -----------------------: |
| A    | 1ms 미만              | 2,133 |                   65.855 |
| B    | 1ms 이상 50ms 이하    |    75 |                  287.656 |
| C    | 50ms 초과             |     1 |                   54.467 |

횟수로 보면 1ms 미만인 작업이 96%를 넘는다. 그런데 시간을 가장 많이 쓴 건 가운데 75개다. 이 파일을 Performance 탭에서 다시 연다면 FCP 뒤 500ms를 선택하고 Bottom-up에서 이 구간에 반복해서 등장하는 함수부터 찾아볼 것 같다. 가장 긴 막대 하나를 아무리 들여다봐도 나머지 75개가 무슨 일을 했는지는 알 수 없다.

### 같은 네이버를 다시 열어도 그럴까?

새 프로필로 네이버 메인을 10번 열었다.[^7] 앞에서 내려받은 `trace_processor`를 네이버 예제의 압축을 푼 디렉터리에 두고 다음 명령을 실행하면 된다.

```bash
for file in samples/naver-*.json; do
  echo "$file"
  python3 trace_processor query -f naver.sql "$file"
done
```

시간 단위는 모두 ms다. 첫 열의 FCP는 `before`의 `window_ms`다. 오른쪽 두 열은 `after`의 `busy_ms`를 작업 길이에 따라 나눴다.

| 회차 |     FCP | FCP 전 작업 합계 | FCP 직후 500ms 작업 합계 | 50ms 이하 | 50ms 초과 |
| ---: | ------: | ---------------: | -----------------------: | --------: | --------: |
|    1 | 430.865 |           70.199 |                  454.454 |   198.130 |   256.324 |
|    2 | 313.130 |           57.786 |                  407.978 |   353.511 |    54.467 |
|    3 | 308.758 |           54.528 |                  416.141 |   359.839 |    56.302 |
|    4 | 315.857 |           72.359 |                  407.751 |   349.566 |    58.185 |
|    5 | 313.078 |           69.394 |                  415.674 |   353.721 |    61.953 |
|    6 | 310.305 |           67.432 |                  398.262 |   398.262 |     0.000 |
|    7 | 331.253 |           75.048 |                  399.099 |   399.099 |     0.000 |
|    8 | 316.291 |           71.064 |                  406.375 |   348.363 |    58.012 |
|    9 | 323.190 |           81.645 |                  402.646 |   346.824 |    55.822 |
|   10 | 348.857 |           51.508 |                  405.834 |   350.159 |    55.675 |

탐색 시작부터 FCP까지는 10번 모두 50ms를 넘긴 작업이 없었다. FCP 직후 500ms에 작업이 차지한 시간의 중앙값은 407.063ms였다. 10번 중 2번은 FCP 직후 500ms 동안 50ms를 넘긴 작업이 하나도 없었다. 6회차와 7회차가 그랬다. 그런데 두 번 모두 500ms 중 약 400ms를 작업에 썼다. 50ms를 넘긴 작업이 하나 있었던 2회차(407.978ms)와 비교해도 차이는 10ms가 채 안 된다.

첫 번째 녹화에서 긴 작업이 차지한 256.324ms도 검산해 볼 수 있다. `naver-1.json`에 `detail.sql`을 실행하면 두 행이 나온다.

| FCP 이후 시작(ms) | 전체 길이(ms) | 500ms 안에 포함된 시간(ms) |
| ----------------: | ------------: | -------------------------: |
|           103.225 |        64.824 |                     64.824 |
|           308.500 |       378.127 |                    191.500 |

두 번째 작업은 FCP에서 308.500ms가 지난 뒤 시작했다. 500ms까지만 세면 191.500ms가 들어온다. 이때 50ms를 넘는지 판단하는 기준은 작업의 전체 길이(`dur`)이고, 합계에 넣는 값은 구간 안에 들어온 길이(`overlap_ns`)다. 앞에서 목차의 레이아웃을 FCP에서 잘랐던 것과 같은 계산이다.

### 그럼 검색창에 글자를 입력하면 얼마나 기다릴까?

500ms 중 407.978ms를 작업에 썼다고 해서 키를 누른 사람이 407.978ms를 기다렸다는 뜻은 아니다. 가령 10ms짜리 작업이 40개 있다면 첫 번째 작업이 끝났을 때 입력을 처리할 수도 있다. 앞의 녹화에는 키를 누른 적이 없으니 이번에는 네이버를 다시 열고 검색창에 영문 `a`를 한 번 입력했다. 검색어는 제출하지 않았다.

여기서 궁금한 건 키 입력이 발생하고 브라우저가 이벤트를 처리하기 시작할 때까지 걸린 시간이다. [Event Timing API의 `processingStart`](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceEventTiming/processingStart)에서 `startTime`을 빼면 이 [입력 지연](https://web.dev/articles/optimize-input-delay)을 구할 수 있다. 첫 입력은 `first-input`으로 따로 받아 볼 수 있다.[^8] 새로 연 페이지에서 첫 동작으로 키를 누른 뒤 아래 코드를 실행해도 `buffered: true` 덕분에 이미 기록된 값을 읽을 수 있다. 검색창을 먼저 클릭했다면 그 클릭이 첫 입력일 수 있으니 `name`부터 확인한다.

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

처음에는 페이지에서 FCP와 검색창의 포커스를 확인한 다음 키를 보냈다. [첫 실험의 기록 20개](/demos/perfetto-sql-chrome-trace/naver-input.csv)에서 FCP 직후 500ms 안에 들어온 입력은 9개였다. 입력 지연은 길어야 1.4ms였다. 그런데 이 방법에는 문제가 있다. **지금 키를 눌러도 되는지 확인하는 코드도 메인 스레드에서 실행된다.** 긴 작업이 끝날 때까지 확인이 밀리면 정작 궁금했던 순간을 놓친다.

### 긴 작업 한가운데서 키를 누르면?

이번에는 앞서 네이버 메인을 녹화한 Chrome 159로 돌아왔다. 입력을 보낼 때마다 새 프로필로 네이버를 열고 같은 탭에서 크롬 트레이스와 Event Timing을 함께 기록했다. 페이지의 `PerformanceObserver`가 FCP를 보고하면 그때부터는 브라우저 밖의 Node.js에서 타이머를 돌렸다. 시간이 되면 페이지 상태를 다시 묻지 않고 Chrome DevTools Protocol의 `Input.dispatchKeyEvent`로 키를 보냈다.[^9] 네이버에 일부러 느린 코드를 추가하지는 않았다.

FCP를 통지받고 90ms에서 115ms 사이에 키를 보낸 경우와 1,500ms 뒤에 보낸 경우를 10번씩 측정했다. 20번 모두 첫 입력이 `keydown`이었고 검색창에 `a`가 들어갔다. 타이머를 언제 맞췄든 실제로 긴 작업 도중에 입력이 들어갔는지는 녹화를 열어 봐야 한다.

[Chrome 159 입력 녹화 발췌본 20개와 SQL, 측정 결과 CSV 내려받기](/demos/perfetto-sql-chrome-trace/naver-keys.zip)

`samples/key-12.json`을 열고 `input.sql`을 실행해 보자. 이 파일에서 `EventTiming`의 시작 시각은 키가 눌린 시각이다. 이 시각을 포함하는 50ms 초과 `RunTask`를 찾는다. 앞에서는 두 구간이 겹친 길이를 구했는데, 이번에는 한 시점이 구간 안에 있는지만 확인하면 된다.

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

`EventTiming`은 프레임 ID로 문서와 연결하고, `RunTask`는 탐색이 기록된 메인 스레드에서 찾았다. `processingStart`와 `timeStamp`는 이미 ms 단위다. 반면 Perfetto의 `ts`와 `dur`는 나노초라서 100만으로 나눴다. `LEFT JOIN`을 쓴 덕분에 긴 작업과 겹치지 않아도 입력 지연은 남는다.

첫 번째 시간 열은 `input.csv`의 `from_fcp_ms`다. 키 입력 시각에서 `PerformancePaintTiming`의 FCP를 뺐다. 이번 20회에서 이 API가 보고한 FCP는 모두 4ms의 배수였다. 원본 트레이스의 `firstContentfulPaint`를 기준으로 계산하면 몇 ms 차이가 나므로 이 열은 정수로 반올림했다. 작업의 남은 시간과 입력 지연을 계산할 때는 FCP를 쓰지 않았다.

| 파일   | FCP 이후 입력(ms) | 작업 전체(ms) | 입력 당시 남은 시간(ms) | 입력 지연(ms) |
| ------ | ----------------: | ------------: | ----------------------: | ------------: |
| key-12 |               143 |        61.731 |                  56.846 |        59.918 |
| key-01 |               164 |        55.619 |                  13.424 |        16.598 |
| key-16 |               165 |          NULL |                    NULL |         4.818 |

12회차에서는 작업이 시작되고 4.885ms 만에 키가 눌렸다. 남은 56.846ms가 지나고도 3.072ms가 더 흐른 뒤에야 브라우저가 이벤트 처리를 시작했다. 이 3.072ms에 무슨 일이 있었는지는 위 쿼리로 알 수 없다.

오히려 재미있는 건 마지막 두 줄이다. 두 번 모두 FCP에서 약 165ms 뒤에 키를 눌렀다. 1회차에서는 아직 작업이 13.424ms 남아 있었다. 16회차에도 65.457ms짜리 작업이 있었지만 키를 누르기 6.346ms 전에 이미 끝났다. 그래서 더 긴 작업이 있었던 16회차에서 입력을 더 빨리 처리했다.

| 입력 시점                              | 횟수 | 입력 지연 중앙값(ms) | 최솟값(ms) | 최댓값(ms) |
| -------------------------------------- | ---: | -------------------: | ---------: | ---------: |
| FCP 직후 500ms 안, 50ms 초과 작업 도중 |    9 |               39.638 |     16.598 |     59.918 |
| FCP 직후 500ms 안, 해당 작업 밖        |    1 |                4.818 |      4.818 |      4.818 |
| FCP 이후 1,500ms 이상, 해당 작업 밖    |   10 |                1.806 |      1.090 |      4.214 |

앞에서 500ms 동안 메인 스레드가 얼마나 바빴는지 구할 때는 작업을 전부 더했다. 키를 누른 사람 입장에서는 이미 끝난 작업을 기다릴 일이 없다. 그래서 이번에는 키가 눌린 순간에 실행 중이던 작업이 언제 끝났는지를 봤다.

이 실험에서는 긴 작업과 겹치도록 입력 시점을 골랐다. 10번 중 9번 겹쳤다고 해서 네이버 방문자의 90%가 이런 지연을 겪는다는 뜻은 아니다. 첫 실험은 Chrome 152의 시크릿 탭을 재사용했고 이번에는 Chrome 159에서 매번 새 프로필을 썼으므로 두 실험의 차이를 입력 방식 하나로 설명할 수도 없다. 여기서 잰 시간은 이벤트 처리가 시작될 때까지다. 입력한 글자가 화면에 보일 때까지 걸린 시간은 이보다 길 수 있다.

### 키를 누른 순간 크롬은 무슨 일을 하고 있었을까?

12회차에서 입력을 기다리게 한 61.731ms짜리 작업을 열어 봤다. 검색창에 글자를 넣기도 전에 시작한 작업이니 검색어 자동 완성 코드부터 찾아볼 이유는 없다. 앞에서 102ms짜리 작업을 펼쳐 봤을 때처럼 `descendant_slice()`로 안쪽을 들여다보자.

`samples/key-12.json`에서 `work.sql`을 실행한다. 앞의 `input.sql`에서 `keys`까지는 같다. 마지막 `SELECT`부터 바꿔 입력 시각을 포함하는 작업이 있을 때만 그 안의 함수 호출, 스타일 계산, 레이아웃을 꺼냈다.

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

`FunctionCall`은 함수 이름과 소스 위치를 `args.data`에 기록하고, `Layout`과 `UpdateLayoutTree`는 호출 스택의 첫 항목에 기록한다. 그래서 파일명과 마찬가지로 함수 이름(`fn`), 행(`line`), 열(`col`)도 `COALESCE`로 두 경로에서 찾았다.

시작 시각은 긴 작업이 시작한 순간을 0으로 잡았다. 파일명은 짧게 줄였다. 키를 누른 시각은 이 표에서 4.885ms다.

| 시작(ms) | 이벤트           | 길이(ms) | 스크립트 | 다시 배치할 객체 수 |
| -------: | ---------------- | -------: | -------- | ------------------: |
|    0.014 | FunctionCall     |   60.704 | index    |                     |
|   14.520 | UpdateLayoutTree |    0.142 | nlog2    |                     |
|   14.666 | Layout           |    0.063 | nlog2    |                   6 |
|   33.810 | UpdateLayoutTree |    2.863 | main     |                     |
|   36.676 | Layout           |   15.676 | main     |               1,451 |
|   61.368 | FunctionCall     |    0.010 | index    |                     |

키를 누른 순간에는 첫 번째 `FunctionCall`이 실행 중이었다. [index 번들](https://pm.pstatic.net/resources/js/index.1872e9f7.js)의 25행 1377열을 열어 보니 큐에서 작업을 꺼내 콜백을 호출하는 함수 `At`이 나왔다. 이 이름만으로는 화면에서 뭘 하려던 건지 알기 어렵다. 대신 그 안에서 레이아웃을 두 번 요청한 코드가 각각 다른 파일에 남아 있었다.

첫 번째는 [nlog2 번들](https://pm.pstatic.net/resources/js/nlog2.43919399.js)의 13행 129012열이다. 여기서도 이 블로그의 목차처럼 `window.scrollY`를 읽었다. 이때 레이아웃에 걸린 시간은 0.063ms였다.

두 번째는 [main 번들](https://pm.pstatic.net/resources/js/main.3d00b444.js)의 5행 11690열이다. 툴팁을 닫은 적이 있는지 쿠키로 확인하고, 툴팁을 보여 줄 수 있는 위치에 요소가 들어왔는지 검사하는 코드였다. 위치를 검사하는 부분만 변수 이름을 풀어서 옮기면 이렇다.

```js
function checkPosition() {
  const top = elementRef.current?.getBoundingClientRect().top || 0
  if (top <= (window.innerHeight / 3) * 2) {
    setEnabled(true)
  }
}
```

여기서도 `useEffect` 안에서 스크롤 리스너를 등록하자마자 함수를 한 번 호출했다. 요소 하나의 위쪽 좌표를 읽으려는 순간 크롬은 스타일을 갱신하는 데 2.863ms, 레이아웃을 계산하는 데 15.676ms를 썼다. 이때 다시 배치해야 한다고 표시된 객체가 1,451개였다. 툴팁 하나가 이 객체들을 전부 변경했다는 뜻은 아니다. 그전에 다른 코드가 바꿔 놓은 내용도 좌표를 읽을 때 반영해야 할 수 있다.

입력과 겹친 긴 작업 9개를 모두 확인했다. 9개 모두 같은 두 위치에서 같은 순서로 레이아웃이 발생했다.[^10] 두 번째 레이아웃은 짧게는 13.205ms, 길게는 20.166ms가 걸렸다.

그렇다면 12회차에서 툴팁 때문에 59.918ms를 기다린 걸까? 키를 누른 4.885ms부터 두 번째 스타일 계산이 시작한 33.810ms까지 이미 28.925ms가 지났다. 또 60.704ms짜리 함수 호출 안에 두 번의 스타일 계산과 레이아웃이 모두 포함돼 있다. 함수 호출 전체에서 네 구간의 합계인 18.744ms를 빼면 41.960ms가 남는다. 여기에는 키를 누르기 전의 시간도 들어 있다. 이 녹화에는 그 시간을 함수별로 나눌 자바스크립트 CPU 프로파일이 없다. 어느 코드가 나머지 시간을 많이 썼는지 확인하려면 다음 녹화에서 호출 스택을 샘플링하고 이 작업의 안쪽을 다시 봐야 한다.

## 직접 녹화한 파일에서 결과가 0행이라면

[Chrome DevTools의 Performance 탭](https://developer.chrome.com/docs/devtools/performance/reference)에서 무엇을 분석할지에 따라 녹화 방법을 고른다.

- **첫 화면만 분석한다면** Record and reload를 누른다. 페이지를 새로고침하고 로드가 끝난 뒤 몇 초가 지나면 녹화가 자동으로 멈춘다.
- **입력 지연까지 분석한다면** Record를 먼저 누른다. 녹화 중에 페이지를 새로고침하고 검색창에 글자를 입력한다. 화면에 글자가 나타나면 Stop을 누른다.

Save profile로 [저장한 JSON](https://perfetto.dev/docs/getting-started/other-formats)을 Perfetto에서 연다. 이미 열린 페이지에서 키를 누르는 순간만 녹화했다면 `EventTiming`이 있어도 `input.sql`은 0행을 반환할 수 있다. 이 쿼리는 `navigationStart`에서 얻은 프레임 ID로 입력을 찾기 때문이다. 자기 사이트에서 실행할 때는 `nav`의 네이버 주소도 녹화한 페이지의 URL로 바꾼다.

`layout.sql`을 다른 사이트의 녹화 파일에 그대로 실행하면 블로그의 로컬 주소와 일치하는 행이 없어서 결과가 비어 있다. 이때는 `inspect.sql`로 탐색 한 번을 고르는 편이 쉽다.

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

이 쿼리는 어디서 행이 사라지는지 찾으려고 `LEFT JOIN`을 썼다. `commits`는 탐색 시작과 FCP 사이에 프레임 ID가 일치하는 `CommitLoad`의 개수다. URL은 아직 비교하지 않는다. 예제의 `react-1.json`에서는 한 행이 나오고 `fcps`와 `commits`가 모두 1이다.

| 결과                           | 다음에 확인할 것                                                                                                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 0행                            | `inventory.sql`로 `navigationStart`가 있는지 본다. 있으면 `keys.sql`에서 `Layout`을 `navigationStart`로 바꿔 URL 키가 남았는지 확인한다. |
| `fcps = 0`                     | 같은 트랙에 탐색 ID가 일치하는 FCP가 없다. 이때 `commits`도 쿼리 구조상 0이다. 새로고침부터 다시 녹화해 본다.                            |
| `fcps = 1`, `commits = 0`      | `CommitLoad` 유무와 `args.data.frame` 값을 확인한다. 탐색 시작으로 대신하면 앞의 빈 문서까지 포함될 수 있다.                             |
| 둘 다 1인데 `layout.sql`만 0행 | `isOutermostMainFrame` 키와 문서 전환 전후 URL을 확인한다. 리다이렉트가 있으면 두 URL이 다를 수 있다.                                    |
| 하나라도 2 이상                | 조인한 뒤 같은 레이아웃이 여러 행으로 늘어날 수 있다. 후보의 시각과 URL을 대조하기 전에는 합계를 쓰지 않는다.                            |

한 번만 골라 확인할 때는 `layout.sql`의 `LIKE`가 들어간 조건 두 줄을 `AND id = 0`처럼 바꿀 수 있다. 여기서 0은 `inspect.sql` 결과의 `nav_slice` 열에서 고른 값이다. 트레이스를 다시 열었을 때는 번호를 다시 확인한다. 파일 여러 개에 같은 쿼리를 돌릴 때는 주소 조건을 유지한다.

실제로 Chrome DevTools의 [강제 레이아웃 테스트 파일](https://raw.githubusercontent.com/ChromeDevTools/devtools-frontend/5d25ab0f6c3fbf3bd98cd8e8a416a11ad428a135/front_end/panels/timeline/fixtures/traces/forced-reflow.json.gz)에서도 확인했다. `LIKE 'https://%'`만 적용하고 최상위 프레임 조건을 빼면 3행이다. 그 조건을 넣으면 `https://www.w3schools.com/css/` 한 행만 남고 FCP는 136.504ms, 레이아웃은 2번에 18.954ms다. 반면 [버튼 클릭 테스트 파일](https://raw.githubusercontent.com/ChromeDevTools/devtools-frontend/5d25ab0f6c3fbf3bd98cd8e8a416a11ad428a135/front_end/panels/timeline/fixtures/traces/slow-interaction-button-click.json.gz)에는 `navigationStart`도 FCP도 없다. 이 파일로 첫 화면에 걸린 시간은 구할 수 없다.

## 다음 PR에서도 같은 기준으로 비교하려면

예제의 `compare.py`는 파일마다 `layout.sql` 결과를 CSV로 받아 URL별로 중앙값과 범위를 계산한다. 위에서 받은 `trace_processor`와 Python 3만 있으면 된다. 인자를 생략하면 예제 10개를 읽는다.

```bash
python3 compare.py
```

실제 PR에서는 비교할 한 페이지를 정하고 변경 전과 후를 같은 URL에서 번갈아 연다. 두 버전에서 창 크기, CPU 감속, 캐시 상태, 로그인 여부를 맞추고 같은 동작을 한 번씩 녹화한다. 전후 파일을 각각 `before`와 `after`에 모았다면 `layout.sql`의 URL 조건을 자기 사이트에 맞춘 다음 이렇게 실행할 수 있다.

```bash
python3 compare.py layout.sql before/*.json
python3 compare.py layout.sql after/*.json
```

이 스크립트는 한 파일에서 한 번의 탐색을 기대한다. 결과가 0행이거나 여러 행이면 파일 이름과 행 수를 출력하고 멈춘다. 예를 들어 변경 후 5개 중 가장 느린 녹화에 FCP가 누락됐을 때 그 파일을 조용히 빼 버리면 4개만으로 성능이 좋아졌다고 판단할 수도 있다. 이때는 `inspect.sql`로 그 파일부터 확인한다.

홈과 글은 콘텐츠가 다르므로 앞의 표를 코드 변경 전후의 차이로 해석할 수 없다. 5회만으로 드물게 느린 경우의 분포를 설명하기도 어렵다. 그래서 중앙값 옆에 최솟값과 최댓값을 남기고, 파일별 값에서 다시 열어 볼 녹화를 고른다. 분석할 파일이 많아지면 [Batch Trace Processor](https://perfetto.dev/docs/analysis/batch-trace-processor)로 여러 트레이스에 같은 질의를 실행할 수도 있다.

## AI에게 성능 분석을 맡긴다면

“첫 화면이 뜰 때까지 레이아웃이 몇 번 발생했어?”라고 물었을 때 AI가 2번이라고 답했다고 해 보자. 앞에서 본 것처럼 프레임 ID까지만 맞추면 실제로 2번이 나온다. 답을 검토하는 데 필요한 건 두 번이라는 숫자보다 그 두 행이다. 시작 시각 옆에 `CommitLoad`를 한 열만 붙여도 한 번은 문서가 바뀌기 전이었다는 게 보인다.

그래서 코딩 에이전트에 **집계에 넣은 행과 뺀 행을 함께 보여 달라**고 요청한다. 예제 압축을 푼 디렉터리에서 다음 요청을 그대로 써 볼 수 있다. `prompt.txt`에도 넣어 뒀다.

```text
samples/react-1.json에서 글이 열리고 첫 콘텐츠가 보일 때까지 최상위 문서의 레이아웃 횟수와 누적 시간을 구해 줘.
먼저 python3 trace_processor query -f inventory.sql samples/react-1.json을 실행해 줘.
필요한 이벤트와 속성이 실제로 있는지 확인하고 없는 값은 추정하지 마.
탐색 ID, 프레임 ID, 문서 전환 시각과 FCP를 먼저 보여 줘.
각 Layout의 시작과 끝, 포함 여부와 이유, 실제로 더한 시간을 표로 남겨 줘.
집계 SQL은 candidate.sql로 저장하고 layout.sql과 같은 열 이름과 단위를 사용해 줘.
입력 파일과 기존 SQL은 수정하지 마. 관찰한 사실과 원인 가설은 구분해 줘.
```

로컬에서 실행하는 경우에도 명령 출력은 모델에 전달될 수 있다. 실제 서비스의 녹화에는 URL의 쿼리 문자열이나 내부 파일 경로가 들어갈 수 있으므로 공유할 수 있는 값만 남겨야 한다. 파일을 읽을 수 없는 채팅에서는 `inventory.sql` 결과와 필요한 키 목록을 먼저 주고 SQL만 받아 로컬에서 실행해도 된다.

### 다른 녹화로 답을 검증하기

첫 번째 파일에서 1회, 79.992ms가 나왔다고 쿼리를 바로 채택하면 어떤 문제가 생길까. 예제의 `uncut.sql`은 이를 보여 주려고 만든 오답이다. 구간과 겹치는 행을 제대로 고르지만 겹친 길이를 계산하는 대신 `s.dur`를 통째로 더한다.

```bash
python3 compare.py uncut.sql samples/react-1.json samples/react-4.json
python3 compare.py layout.sql samples/react-1.json samples/react-4.json
```

| 파일    | 횟수 | 행 전체를 더한 시간 | 겹친 시간만 더한 결과 |
| ------- | ---: | ------------------: | --------------------: |
| react-1 |    1 |            79.992ms |              79.992ms |
| react-4 |    3 |            84.400ms |              84.304ms |

첫 파일은 두 답이 같다. 네 번째 파일에서 횟수까지 맞았는데 0.096ms가 더 나왔다. 이 차이를 보고 다시 확인할 곳은 `WHERE`로 고른 행보다 `SUM` 안의 식이다. 위 명령의 `uncut.sql` 자리에 에이전트가 만든 `candidate.sql`을 넣으면 같은 검사를 할 수 있다. 만약 84.400ms가 나왔다면 정답을 알려 주기 전에 이렇게 물어볼 수 있다.

> FCP에 걸친 레이아웃의 시작 시각과 끝 시각, FCP를 한 행으로 보여 줘. 그중 어떤 두 값을 빼서 합계에 더했는지 설명해 줘.

여기서 에이전트가 내놓은 행을 앞에서 실행한 `rows.sql`의 네 번째 행과 비교한다. 시작과 끝 시각은 맞는데 `counted_ms` 대신 `full_ms`를 더했다면 차이가 생긴 식까지 찾아낸 것이다. 리뷰를 마친 쿼리는 파일로 남긴다. 그다음 PR에서는 동일한 요청을 모델에 다시 보내지 않고 저장한 SQL을 실행하면 된다.

### 같은 파일에 질문을 이어 갈 때

매번 CLI를 새로 실행하면 매번 트레이스를 처음부터 읽는다. Trace Processor v60.0의 `python3 trace_processor help agent`에는 한 번 읽은 파일에 여러 쿼리를 보내는 방법이 나온다. macOS에서 아래처럼 실행했다. 마지막 명령은 이 예제에서 만든 세션을 종료한다.

```bash
python3 trace_processor server unix --name blog-perfetto-demo --daemonize samples/react-1.json
python3 trace_processor query --remote blog-perfetto-demo -f inventory.sql
python3 trace_processor query --remote blog-perfetto-demo -f stack.sql
python3 trace_processor server kill blog-perfetto-demo
```

Perfetto 공식 문서에는 Codex나 Claude Code에서 쓸 수 있는 스킬도 있다.[^11] 여기서는 스킬을 설치하지 않고 CLI로 실행했다.

## 내 서비스에서는 어떤 쿼리부터 쓰면 좋을까?

검색창을 고친 뒤 “가끔 첫 글자가 늦게 찍힌다”는 제보를 받았다고 하자. 이때 긴 작업을 길이순으로 정렬하면 16회차의 65.457ms짜리 작업이 12회차의 61.731ms짜리 작업보다 위에 나온다. 그런데 16회차의 작업은 키를 누르기 전에 이미 끝났다. 이 순서대로 조사하면 정작 입력을 기다리게 한 작업은 나중에 보게 된다.

그래서 쿼리를 쓰기 전에 **결과 한 행이 무엇을 뜻하는지, 어느 열로 정렬할지**부터 정하는 게 좋다. 이 경우에는 키를 한 번 누를 때마다 한 행을 만들고 입력 지연이 긴 순서대로 보고 싶다. 그러면 `FROM`에 어떤 이벤트를 넣을지, `LEFT JOIN`으로 무엇을 붙일지도 정해진다. 입력을 기준으로 그 순간 실행 중이던 작업을 붙이면 긴 작업이 없는데도 입력이 늦었던 경우까지 남길 수 있다.

| 조사할 증상                               | 결과 한 행               | 먼저 볼 열                                                              | 예제에서 가져올 쿼리                                                                   |
| ----------------------------------------- | ------------------------ | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 배포 후 첫 화면이 늦게 뜬다               | 페이지를 한 번 연 기록   | FCP가 늦은 순으로 보고 레이아웃 시간도 늘었는지 비교한다                | [블로그 예제](/demos/perfetto-sql-chrome-trace/traces.zip)의 `layout.sql`, `rows.sql`  |
| 첫 화면이 뜬 뒤 잠깐 버벅인다             | FCP 직후 500ms 구간 하나 | 작업 시간 합계가 큰 구간을 고르고 어떤 길이의 작업이 많이 쌓였는지 본다 | [네이버 예제](/demos/perfetto-sql-chrome-trace/naver.zip)의 `naver.sql`, `buckets.sql` |
| 검색창에서 가끔 입력 처리가 늦게 시작된다 | 키 입력 한 번            | 입력 지연이 큰 순으로 보고 그때 실행 중이던 작업의 남은 시간과 비교한다 | [입력 예제](/demos/perfetto-sql-chrome-trace/naver-keys.zip)의 `input.sql`, `work.sql` |

예를 들어 한 페이지에서 키를 여러 번 눌렀다면 `input.sql`의 `keys`에서 `SELECT n.track_id`를 `SELECT n.track_id, n.ts AS nav_start`로 바꾼다. 마지막 `SELECT`에 `ROUND((k.pressed - k.nav_start) / 1e6, 3) AS pressed_ms`를 추가하고 쿼리 맨 끝에 `ORDER BY k.delay_ms DESC`를 붙인다. 첫 줄의 `pressed_ms`가 탐색 시작 후 몇 ms 지점을 확대해야 하는지 알려 준다. `remaining_ms`가 `NULL`이면 그 순간에 50ms를 넘는 작업이 없었다는 뜻이다. 더 짧은 작업까지 확인하려면 `t.dur > 50000000`을 `t.dur > 0`으로 바꿔 본다.

실제로 `key-16.json`에서 조건을 바꾸니 `NULL`이었던 자리에 4.587ms가 나왔다. 키를 눌렀을 때 10.374ms짜리 작업이 실행 중이었고, 그중 4.587ms가 남아 있었다. 입력 지연은 4.818ms였다. 긴 작업이 없다는 이유로 이 녹화를 빼 버렸다면 짧은 작업이 끝나고 불과 0.231ms 뒤에 입력 처리가 시작됐다는 사실도 놓쳤을 것이다.

예제는 파일마다 한 번만 페이지를 열었다. 자기 사이트에서는 `nav`의 URL을 바꾸고, 같은 주소를 여러 번 열었다면 `inspect.sql`로 탐색을 하나 고른 뒤 그 문서에 머문 시간 안의 입력만 남겨야 한다. 같은 프레임에서 다른 문서를 열 때도 프레임 ID가 유지될 수 있기 때문이다.

### 한 파일에서 검산하고 여러 파일에 돌리기

1. **녹화 한 개에서 기준이 될 이벤트를 찾는다.** `inventory.sql`로 필요한 이벤트가 있는지 확인하고 `keys.sql`로 속성을 펼쳐 본다. 클릭부터 녹화해서 FCP가 없다면 첫 화면을 비교할 수 없다. 이때는 녹화를 더 일찍 시작한다.
2. **합계를 내기 전에 원래 행을 본다.** 시작 시각, 끝 시각, 집계에 넣을 시간을 나란히 출력한다. 조인하기 전 키 입력이 10개였다면 작업을 붙인 뒤에도 입력이 10개 남았는지 확인한다. 행이 늘었다면 한 입력에 여러 작업이 붙었는지, 줄었다면 짝이 없는 입력을 빠뜨렸는지 본다.
3. **조건에 걸치거나 벗어나는 파일로 검산한다.** 이 글의 `react-4`처럼 작업 도중에 FCP가 찍힌 파일과 `key-16`처럼 입력 직전에 긴 작업이 끝난 파일이 좋다. AI에 SQL 작성을 맡길 때도 이 두 경우에 어떤 행이 남아야 하는지 직접 확인한다.
4. **같은 쿼리로 느린 녹화와 빠른 녹화를 한 개씩 고른다.** 파일명과 탐색 시작 기준 시각을 결과에 남겨 두면 Performance 탭에서 해당 구간을 바로 찾을 수 있다. 느린 쪽에서만 보이는 호출이 있는지, 양쪽에 다 있다면 실행 순서나 횟수가 달랐는지 비교한다.

### 쿼리 결과를 보고 다음에 할 일

가령 입력 지연은 60ms인데 입력할 때 남아 있던 작업이 57ms라면 그 작업을 펼쳐 볼 만하다. 반대로 3ms밖에 남지 않았다면 그 작업을 전부 없애도 설명되지 않는 시간이 길다. 이때는 작업이 끝나고 이벤트 처리가 시작되기 전까지 타임라인을 더 살펴본다. 입력 처리는 바로 시작됐는데 글자가 늦게 보인다면 이벤트 핸들러가 끝난 시각과 다음 페인트까지도 확인해야 한다.

내 블로그의 목차와 네이버의 툴팁은 둘 다 스크롤 리스너를 등록하자마자 요소의 위치나 스크롤 위치를 읽었다. 그런데 블로그에서 첫 화면을 앞당기려면 목차보다 82.491ms가 걸린 첫 레이아웃을 먼저 살펴보겠다. 네이버의 12회차에서는 키를 누른 뒤에 툴팁의 위치를 읽으면서 레이아웃에 15.676ms를 썼으니 그 호출을 조사할 이유가 있다. 같은 모양의 코드를 보고도 다음에 열어 볼 곳이 달라졌다.

코드를 고친 뒤에는 쿼리를 한 번 더 돌린다. 목차라면 FCP가 앞당겨졌는지, 검색창이라면 키를 누른 뒤 처리가 시작되기까지 덜 기다렸는지부터 본다. 그때 비교할 수 있도록 처음 문제를 재현한 녹화와 쿼리를 PR에 함께 남겨 두면 좋다. 녹화에 사용자 정보가 들어 있다면 공유할 수 있는 이벤트와 속성만 추린다.

[^1]: [web.dev, First Contentful Paint](https://web.dev/articles/fcp). FCP는 텍스트나 이미지 같은 콘텐츠가 처음 그려진 시점이다. 이때 페이지의 모든 요소가 보이는 것은 아니다.

[^2]: [Perfetto, Trace Processor](https://perfetto.dev/docs/analysis/trace-processor). 이 글의 SQL과 CLI 명령은 Trace Processor v60.0에서 실행했다.

[^3]: 2026년 12월 30일 [블로그 소스 `ec56d159`](https://github.com/yceffort/blog/commit/ec56d15943d5fbb5aadf3147737590e6aa0a35a3)를 Next.js 16.4.5로 빌드했다. Apple M1, macOS 27.2.1에서 헤드리스 Chrome 159.0.8154.113을 매번 새 프로필로 실행했다. 창 크기는 1440×900으로 맞추고 CPU와 네트워크 감속 없이 `--trace-startup`으로 3초씩 녹화했다. [블로그 녹화 발췌본과 SQL](/demos/perfetto-sql-chrome-trace/traces.zip)

[^4]: `slice`와 `args`의 열 정의는 [PerfettoSQL Prelude](https://perfetto.dev/docs/analysis/sql-tables)에 있다. `EXTRACT_ARG()`, `ancestor_slice()`, `descendant_slice()`의 사용법과 반환값은 [PerfettoSQL 시작 가이드의 Advanced Querying 절](https://perfetto.dev/docs/analysis/perfetto-sql-getting-started)에서 확인할 수 있다.

[^5]: [Chrome DevTools, Forced reflow](https://developer.chrome.com/docs/performance/insights/forced-reflow). 레이아웃을 무효화한 코드와 최신 좌표를 읽기 위해 레이아웃을 요청한 코드를 구분할 때 참고했다.

[^6]: [W3C, Long Tasks API](https://www.w3.org/TR/longtasks-1/). 이 글에서는 50ms를 기준으로 크롬 트레이스의 `RunTask`를 분류했다. 브라우저가 `PerformanceObserver`에 보고한 `longtask` 개수를 센 값과는 다를 수 있다.

[^7]: 2026년 12월 30일 오후 7시 31분부터 7시 33분까지 블로그와 같은 장비와 크롬 설정으로 측정했다. [네이버 녹화 발췌본](/demos/perfetto-sql-chrome-trace/naver.zip)에는 탐색 시작과 FCP, 집계 구간에 걸친 메인 스레드의 `RunTask`를 담았다. 원본 JSON에서 직접 계산한 횟수와 시간을 발췌본의 SQL 결과와 대조했다.

[^8]: [W3C, Event Timing API](https://www.w3.org/TR/event-timing/). `startTime`, `processingStart`, `processingEnd`가 각각 어느 시각을 가리키는지와 첫 입력을 기록하는 조건을 설명한다.

[^9]: [Chrome DevTools Protocol, Input.dispatchKeyEvent](https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-dispatchKeyEvent). 브라우저 밖에서 `keyDown`과 `keyUp`을 차례로 보냈다. 입력 지연은 브라우저가 기록한 `keydown` 시각부터 계산했다.

[^10]: [입력 실험 20회분과 SQL](/demos/perfetto-sql-chrome-trace/naver-keys.zip). `input.csv`에서 `remaining_ms`가 있는 9개 파일에 `work.sql`을 실행하면 호출 위치를 대조할 수 있다. 측정 당시의 [nlog2 번들](https://pm.pstatic.net/resources/js/nlog2.43919399.js) 13행 129012열과 [main 번들](https://pm.pstatic.net/resources/js/main.3d00b444.js) 5행 11690열을 확인했다.

[^11]: [Perfetto, Cookbook: Using AI with Perfetto](https://perfetto.dev/docs/getting-started/using-ai). 코딩 에이전트에 스킬을 설치하고 트레이스를 분석하는 예제가 있다.
