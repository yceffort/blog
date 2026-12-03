---
title: '<em>Rust</em>로 만든 체결 서버: 공유 메모리에서 소켓까지'
tags:
  - backend
  - rust
  - finance
  - networking
  - design-patterns
published: true
date: 2026-12-03 16:02:00
series: '증권 체결 웹소켓 서버 만들기'
seriesOrder: 3
description: '체결을 받는 프로세스와 연결을 받는 프로세스를 공유 메모리 링 버퍼로 잇고, 구독 색인과 연결별 큐로 프레임을 내보내는 서버를 Rust로 만든 과정. 링 버퍼의 동시 접근과 재시작에서 지켜야 할 조건, 느린 클라이언트를 끊는 정책과 캡처 대조 결과를 살펴본다'
art:
  undraw: local-server
---

> 이 시리즈의 서버는 학습용으로 직접 만든 것이다. 어떤 회사의 비공개 소스 코드도 참고하지 않았고, 내가 다니는 회사의 코드나 시스템과도 관련이 없다. 근거로 삼은 것은 브라우저에서 관찰할 수 있는 공개 프레임과 공개 문서, 오픈 소스뿐이다.

서버를 띄워 놓고 클라이언트 하나가 삼성전자 체결을 받고 있을 때, 체결을 만들어 내는 프로세스를 `kill -9`로 죽였다. 클라이언트에 오던 프레임이 멈췄다. 3초 뒤에 그 프로세스를 다시 띄우자 프레임이 다시 오기 시작했고, 그 사이 웹소켓 연결은 끊기지 않았으며 `message-id`의 번호도 86에서 87로 이어졌다.

[2편](/2026/11/websocket-trade-server-path-and-os-basics)에서 체결 한 건이 지나는 길을 그렸다. 이번에는 그 길을 코드로 따라가 본다. 체결을 만드는 `feed`와 연결을 받는 `gateway`를 공유 메모리로 잇고, 구독자를 찾아 프레임을 보내는 서버다. 특정 증권사의 내부를 재현한 것은 아니며, 공개된 프레임을 바탕으로 직접 정한 구조다.

> 서버 코드는 [yceffort/ws-trade-server](https://github.com/yceffort/ws-trade-server)에 있고, 인용은 커밋 [`47563840`](https://github.com/yceffort/ws-trade-server/tree/47563840775daf4ac94ab106452730e7beac9a28)을 기준으로 했다. Rust 1.95.0, tokio 1.54.1, tokio-tungstenite 0.30.0, prost 0.14.6을 썼고, 실험과 측정은 모두 Apple M5(10코어)의 macOS에서 했다. 실험마다 실행한 명령은 각주에 적었다.
>
> 저장소에는 그 뒤로 인증, 연결 한도, 종료 통지 같은 실험을 더했고 로그 형식도 바꿨기 때문에, 최신 코드는 이 글에 인용한 코드나 로그 출력과 모양이 다르다.

## Table of Contents

## 프로세스를 둘로 나눈 결과

서버는 실행 파일 두 개로 되어 있다. `feed`는 체결을 만들어 공유 메모리에 쓰고, `gateway`는 웹소켓 연결을 받아 공유 메모리에서 읽은 체결을 내보낸다. 실제 서비스라면 `feed`가 거래소에서 체결을 받겠지만, 여기에는 거래소가 없으므로 `feed`가 종목마다 임의의 체결을 만든다.

첫머리의 실험은 다음과 같이 했다. `gateway`와 `feed`를 띄우고, 클라이언트 하나가 삼성전자 체결을 구독한 채 1초마다 받은 결과를 한 줄씩 출력하게 했다.[^1] 시작한 지 4.5초에 `feed`를 `kill -9`로 죽이고, 7.5초에 다시 띄웠다. 한 줄에 찍은 값은 세 가지다.

- **건수:** 그 1초 동안 받은 체결 프레임의 수다. `feed`는 종목마다 다음 체결까지의 간격을 무작위로 정하므로, `feed`가 살아 있는 동안에도 초마다 건수가 다르다.
- **순번:** 체결 프레임의 `message-id` 헤더는 `연결 ID-번호` 형식이고, 순번은 뒤의 번호다. `gateway`가 연결마다 1부터 하나씩 올려 매기므로, 연결이 끊겼다가 다시 붙으면 1부터 다시 시작한다. 출력에는 그 1초 동안 받은 마지막 프레임의 순번을 찍었다.
- **순번 빠짐:** 1부터 마지막 순번까지의 번호 중 받지 못한 번호의 수다.

```text
1초: 1초 동안 17건, 마지막 순번 17, 순번 빠짐 0
2초: 1초 동안 18건, 마지막 순번 35, 순번 빠짐 0
3초: 1초 동안 22건, 마지막 순번 57, 순번 빠짐 0
4초: 1초 동안 24건, 마지막 순번 81, 순번 빠짐 0
# 4.5초: feed를 kill -9로 종료
5초: 1초 동안 5건, 마지막 순번 86, 순번 빠짐 0
6초: 1초 동안 0건, 마지막 순번 86, 순번 빠짐 0
7초: 1초 동안 0건, 마지막 순번 86, 순번 빠짐 0
# 7.5초: feed를 다시 실행
8초: 1초 동안 7건, 마지막 순번 93, 순번 빠짐 0
9초: 1초 동안 11건, 마지막 순번 104, 순번 빠짐 0
```

`#`으로 시작하는 두 줄은 설명을 위해 덧붙인 것으로, 실제 출력에는 없다. 1초 줄부터 어느 줄까지 건수를 더하면 그 줄의 마지막 순번이 되므로, 받지 못한 번호는 없다. 5초 줄의 5건은 `feed`가 죽기 전에 쓴 체결이고, 6초와 7초에는 한 건도 오지 않았다. `feed`를 다시 띄운 뒤 처음 받은 프레임의 순번은 1이 아니라 87이었다. 연결이 끊겼다가 다시 붙었다면 순번이 1부터 다시 시작했을 것이므로, `feed`가 죽어 있던 3초 동안 같은 웹소켓 연결이 유지됐다는 것을 이 번호로 확인할 수 있다.

같은 시간에 `gateway`가 남긴 로그는 한 줄이다.

```text
seq가 326에서 1로 작아졌다. feed가 다시 뜬 것으로 본다
```

여기서 `seq`는 클라이언트가 보는 순번과 다른 번호다. `feed`가 공유 메모리에 체결을 쓸 때마다 붙이는 내부 번호이고, 구독 여부와 관계없이 모든 종목의 체결에 하나씩 차례로 매기므로 클라이언트가 받은 86건보다 크다. `feed`를 다시 띄우면 이 번호는 1부터 다시 시작하고, `gateway`는 번호가 작아진 것을 보고 재시작으로 판단했다.

<LiveDemo src="/demos/websocket-trade-server-rust-implementation/index.html?view=restart" title="feed를 kill -9로 종료했다가 3초 뒤 다시 실행했을 때 연결과 번호의 변화" height={452} />

연결은 이어졌지만 데이터까지 이어진 것은 아니다. `feed`의 생성기는 재시작할 때 가격을 초기값으로 돌리고, 누적 거래량과 누적 거래대금을 0부터 다시 쌓는다. 중단된 3초 동안의 체결을 복구하는 기능도 없다. `gateway`는 `feed`가 살아 있는지와 무관하게 5초마다 heartbeat를 보내므로, 클라이언트는 그 3초를 체결이 없던 시간과 구분하지 못한다. 위 출력의 "순번 빠짐 0"은 연결 안에서 매기는 번호의 연속성만 확인한다. 연결이 유지되는지와 체결을 빠짐없이 받는지는 따로 검사해야 한다.

## 프로세스 사이를 건너는 메시지

두 프로세스가 공유 메모리에 쓰고 읽을 형식을 먼저 정해야 한다. 클라이언트로 나가는 JSON을 그대로 쓸 수도 있지만, 내부 형식은 protobuf로 따로 정했다. protobuf는 메시지의 모양을 `.proto` 파일에 먼저 적어 두고, 그 정의에 따라 값을 바이트로 바꾸는 직렬화 형식이다. 필드 구성은 관찰한 프레임을 참고했고 타입과 이름은 새로 지었다.

### 같은 체결의 두 가지 모습

같은 체결 한 건을 protobuf와 JSON으로 각각 찍어 보면 차이가 바로 보인다.[^2]

```text
protobuf 레코드 63바이트
08 01 10 01 1a 07 41 30 30 35 39 33 30 20 ae fc
c0 a4 9f 34 28 01 30 01 3a 03 4b 52 57 42 04 08
98 c4 08 4a 04 08 e0 c5 08 50 09 58 02 60 02 6a
06 08 a6 8d 01 10 02 70 09 7a 04 08 d8 e5 4c

JSON 본문 248바이트
{"code":"A005930","dt":"2026-11-19T16:07:36Z","currency":"KRW","exchange":"krx","session":"REGULAR","base":70000,"close":69900,"volume":9,"tradeType":"SELL","changeType":"DOWN","tradingStrength":90.43,"cumulativeVolume":9,"cumulativeAmount":629100}
```

JSON은 키 이름을 매번 글자로 적는다. protobuf는 `.proto` 파일에 적힌 필드 번호만 적고, 이름은 읽는 프로그램이 정의를 보고 안다. 바이트 몇 개를 풀어 보면 다음과 같다.

| 바이트                       | 뜻                                                  | 같은 내용의 JSON                    |
| ---------------------------- | --------------------------------------------------- | ----------------------------------- |
| `08 01`                      | 1번 필드(`seq`)의 값 1                              | 프레임에는 없는 내부 번호           |
| `1a 07 41 30 30 35 39 33 30` | 3번 필드(`code`), 길이 7, 글자 `A005930`            | `"code":"A005930",` 17바이트        |
| `42 04 08 98 c4 08`          | 8번 필드(`price`), 안에 든 정수가 69900             | `"close":69900,` 14바이트           |
| `58 02`                      | 11번 필드(`side`)의 값 2(매도)                      | `"tradeType":"SELL",` 19바이트      |
| `6a 06 08 a6 8d 01 10 02`    | 13번 필드(`trading_strength`), 정수 9043과 자릿수 2 | `"tradingStrength":90.43,` 24바이트 |

위 예제의 필드는 번호와 종류를 담은 1바이트 태그로 시작한다. 태그도 가변 길이 정수여서 필드 번호가 16 이상이면 2바이트 이상이 필요하다. 정수와 열거형 역시 값에 따라 길이가 달라진다.[^3] `Decimal` 안의 정수는 음수도 짧게 적으려고 ZigZag 방식(`sint64`)으로 인코딩하므로, 양수는 실제 값의 두 배로 적힌다. 표의 `98 c4 08`을 그대로 읽으면 139,800이고 가격은 그 절반인 69,900이다. 이 체결에서는 protobuf가 63바이트로, JSON 본문 248바이트의 약 4분의 1이다. STOMP 헤더까지 붙인 372바이트와 비교하면 약 6분의 1이지만, 내부 저장 형식을 고르는 데에는 JSON 본문과의 비교가 더 직접적이다. 링에서 실제로 차지하는 공간에는 뒤에서 볼 길이 칸과 정렬용 여백도 더해진다.

`feed`와 `gateway`는 같은 `.proto` 파일로 Rust 타입을 만든다. 존재하지 않는 필드를 쓰면 컴파일 단계에서 알 수 있다. 다만 서로 다른 버전으로 빌드한 두 프로세스의 호환성까지 컴파일러가 검사해 주지는 않는다. 그 경우에는 필드 번호와 타입을 어떻게 바꿀지 별도로 정해야 한다.

### 가격을 정수 두 개로

가격을 담는 타입은 다음과 같다.[^4]

```proto
// 값 = units / 10^scale. 예: 150.96은 units 15096, scale 2
// 부동소수점을 거치지 않으려고 정수와 자릿수로 나눴다.
message Decimal {
  sint64 units = 1;
  uint32 scale = 2;
}
```

2편에서 본 `tradingStrength`에는 유효 숫자가 19자리인 값이 있었다. 체결강도는 가격과 다른 값이지만, 둘 다 십진수 자릿수를 보존할 수 있도록 같은 `Decimal` 타입을 썼다. `double`로는 이런 값을 모두 정확히 표현할 수 없다. JavaScript의 `0.1 + 0.2`가 `0.30000000000000004`가 되는 것도 이진 부동소수점의 표현 한계 때문이다. 여기서는 값을 정수(`units`)와 소수점 위치(`scale`)로 나눠 보관한다. 예를 들어 90.43은 9043과 2가 된다. `units`가 `i64`이므로 이 방식도 정수 범위 안의 값만 담는다.

JSON으로 내보낼 때도 자릿수를 보존해야 한다. 정수를 `f64`로 바꿔 10의 거듭제곱으로 나눈 뒤 직렬화하면 이미 반올림된 값이 출력된다. 다음 19자리 값에서 차이를 볼 수 있다.

```text
정수와 자릿수 그대로: 104.2857142857142857
f64를 거친 값: 104.28571428571429
```

`gateway`는 나눗셈을 하지 않고 숫자 글자 사이에 소수점을 끼워 넣는다.[^5]

```rust
// units / 10^scale을 f64를 거치지 않고 자릿수 그대로 JSON 숫자로 쓴다. units 15096, scale 2는 150.96이다.
fn number(decimal: &Decimal) -> Box<RawValue> {
    let digits = decimal.units.unsigned_abs().to_string();
    let sign = if decimal.units < 0 { "-" } else { "" };
    let scale = decimal.scale as usize;
    let text = if scale == 0 {
        format!("{sign}{digits}")
    } else {
        // 정수부가 한 자리는 남도록 앞을 0으로 채운다. units 5, scale 2는 0.05다.
        let digits = format!("{digits:0>width$}", width = scale + 1);
        let (whole, fraction) = digits.split_at(digits.len() - scale);
        format!("{sign}{whole}.{fraction}")
    };
    RawValue::from_string(text).expect("부호와 숫자, 소수점으로만 만든 글자는 JSON 숫자다")
}
```

`RawValue`는 유효한 JSON 조각을 보관하는 타입이다. 여기서는 직접 만든 숫자 문자열을 넣어 `"close":150.96`처럼 따옴표 없는 JSON 숫자로 출력한다. 서버에서 자릿수를 지켜도 브라우저의 `JSON.parse`가 `Number`로 바꾸면 정밀도를 잃을 수 있다. 위 값은 2편에서 확인했듯 17자리로 줄어든다. 원래 자릿수가 필요한 클라이언트라면 숫자 토큰을 보존하는 파서 등도 함께 고려해야 한다.

## 공유 메모리 링 버퍼

두 프로세스가 `mmap`으로 같은 파일을 연결하면 같은 메모리를 보게 된다는 것은 2편에서 다뤘다. 그 메모리를 어떻게 나눠 쓸지가 남는다. 정한 구조는 쓰는 프로세스 하나, 읽는 프로세스 여럿인 링 버퍼다. 쓰는 프로세스는 끝까지 쓰면 처음으로 돌아가 오래된 것을 덮어쓰고, 읽는 프로세스를 기다리지 않는다. 느린 `gateway` 하나 때문에 `feed`가 멈추면 안 되기 때문이다.

<LiveDemo src="/demos/websocket-trade-server-rust-implementation/index.html?view=ring" title="링 파일의 구조. 64바이트 헤더 뒤에 8바이트 경계로 정렬한 레코드가 이어진다" height={434} />

위치는 지금까지 쓴 총 바이트 수로 센다. 데이터 영역에서의 실제 위치는 이 숫자를 `capacity`로 나눈 나머지다. `tail`은 쓰기를 마친 위치이고, 읽는 프로세스는 각자 읽은 위치를 자기 메모리에 보관한다. 읽는 위치를 링에 적지 않으므로 쓰는 프로세스가 읽는 프로세스마다 상태를 관리하거나 완료를 기다릴 필요가 없다. 여러 프로세스가 함께 읽을 때의 캐시와 메모리 접근 비용은 별도로 고려해야 한다.

### 파일로 본 링

그림을 실제 바이트로 확인해 봤다. 데이터 영역을 8,192바이트로 작게 잡고 한 종목의 체결만 쓰게 한 뒤, 데이터 영역의 처음과 끝을 읽은 결과다.[^6]

```text
$ xxd -s 64 -l 72 ring
00000040: 4100 0000 0872 1001 1a07 4130 3035 3933  A....r....A00593
00000050: 3020 8586 c2a4 9f34 2802 3001 3a03 4b52  0 .....4(.0.:.KR
00000060: 5742 0408 e8a1 084a 0408 e0c5 0850 0458  WB.....J.....P.X
00000070: 0160 026a 0608 96db 0110 0270 da08 7a05  .`.j.......p..z.
00000080: 08f0 b6fb 4800 0000                      ....H...

$ xxd -s 8200 -l 56 ring
00002008: ffff ffff 0000 0000 0000 0000 0000 0000  ................
00002018: 0000 0000 0000 0000 0000 0000 0000 0000  ................
00002028: 0000 0000 0000 0000 0000 0000 0000 0000  ................
00002038: 0000 0000 0000 0000                      ........
```

첫 4바이트 `41 00 00 00`은 레코드의 길이 65다. 그 뒤의 `08 72`는 내부 번호 114다. 길이 칸 4바이트와 내용 65바이트를 합치면 69바이트이고, 다음 레코드는 8바이트 경계인 72바이트 뒤에서 시작한다. 덤프에서는 남은 3바이트가 0이지만, 쓰기 코드는 이 여백을 매번 0으로 채우지는 않는다. 내부 번호가 1이 아니라 114인 것은 한 바퀴를 돌아 처음 위치를 덮어쓴 뒤이기 때문이다.

둘째 덤프는 데이터 영역의 끝이다. 72바이트 레코드를 113개 쓰면 8,136바이트이고 56바이트가 남는다. 레코드 하나가 들어가지 않으므로 쓰는 프로세스는 길이 칸에 `ff ff ff ff`를 적어 "여기서부터 끝까지는 건너뛰고 처음으로 돌아가라"고 표시한다. 레코드를 끝과 처음에 걸쳐 나눠 쓰지 않으려는 것이다.

모든 레코드가 72바이트라고 가정하면 기본 크기인 1MiB에 14,563개가 들어간다. 전체 입력이 초당 15건이면 약 16분, 초당 1만 건이면 약 1.5초 분량이다. 실제 레코드 크기는 종목과 값에 따라 달라지므로 이 시간은 용량을 가늠하기 위한 계산이다.

### 쓰는 순서와 읽는 순서

문제는 그 덮어쓰기다. 읽는 프로세스가 레코드를 복사하는 도중에 쓰는 프로세스가 한 바퀴를 돌아 그 부분을 덮어쓰면, 복사본에는 옛 레코드와 새 레코드가 섞인다. 2편 끝에서 본 "반쯤 쓰인 값"이다. 이것을 알아채려고 헤더에 `tail_intent`를 하나 더 둔다. 쓰는 프로세스는 바이트를 쓰기 전에 "이제 여기까지 덮어쓸 것이다"라고 먼저 알린다.[^7]

```rust
// 레코드 하나를 쓰는 세 단계. 건너뛰기 표시도 같은 순서를 지킨다.
fn put(&self, size: u64, len: u32, payload: &[u8]) {
    let tail = self.ring.tail().load(Relaxed);
    let end = tail + size;
    // 이전 쓰는 쪽이 tail_intent를 올리고 tail을 올리기 전에 죽었으면 tail_intent가 tail보다 앞서 있다. max는 그 값을 줄이지 않는다.
    self.ring.tail_intent().fetch_max(end, Relaxed);
    // Release 저장만으로는 뒤따르는 바이트 쓰기가 tail_intent보다 먼저 보일 수 있어서 fence를 둔다.
    fence(Release);
    let at = (tail % self.ring.capacity) as usize;
    let bytes = len.to_le_bytes().into_iter().chain(payload.iter().copied());
    for (slot, byte) in self.ring.data()[at..at + 4 + payload.len()].iter().zip(bytes) {
        slot.store(byte, Relaxed);
    }
    self.ring.tail().store(end, Release);
}
```

쓰는 순서는 `tail_intent`를 올리고, 바이트를 쓰고, `tail`을 올리는 세 단계다. 읽는 프로세스는 반대로 움직인다. `tail`을 읽어 새 레코드가 있는지 보고, 바이트를 복사하고, 마지막에 `tail_intent`를 읽는다.[^8]

```rust
pub fn read(&mut self) -> Read {
    let capacity = self.ring.capacity;
    loop {
        // 읽기 전용 매핑이라 Acquire load 대신 Relaxed load와 fence(Acquire)를 쓴다. 쓰는 쪽의 tail 저장(Release)과 짝을 이룬다.
        let tail = self.ring.tail().load(Relaxed);
        fence(Acquire);
        if self.pos == tail {
            return Read::Empty;
        }
        let at = (self.pos % capacity) as usize;
        let data = self.ring.data();
        let mut len = [0; 4];
        load(&data[at..at + 4], &mut len);
        let len = u32::from_le_bytes(len);
        let payload = if len == SKIP {
            None
        } else if len as usize > MAX_PAYLOAD || at + 4 + len as usize > capacity as usize {
            // 쓰는 쪽은 이런 len을 쓰지 않으므로 덮어쓰인 자리다. payload를 읽으면 영역 밖으로 나간다.
            return self.lost();
        } else {
            let mut payload = vec![0; len as usize];
            load(&data[at + 4..at + 4 + payload.len()], &mut payload);
            Some(payload)
        };
        // 쓰는 쪽의 fence(Release)와 짝을 이룬다. 복사한 바이트 중 하나라도 새로 덮어쓴 값이면, 쓰는 쪽이 그 전에 올린 tail_intent가 아래 load에 보인다.
        fence(Acquire);
        if self.ring.tail_intent().load(Relaxed) - self.pos > capacity {
            return self.lost();
        }
        match payload {
            None => self.pos += capacity - at as u64,
            Some(payload) => {
                self.pos += record_size(payload.len());
                return Read::Record(payload);
            }
        }
    }
}
```

핵심은 복사를 마친 뒤의 검사다. `tail_intent`가 자기 위치보다 한 바퀴(`capacity`) 넘게 앞서 있으면 복사하는 동안 그 부분이 덮어쓰였을 수 있으므로 복사본을 버린다.

<LiveDemo src="/demos/websocket-trade-server-rust-implementation/index.html?view=intent" title="복사하는 동안 덮어쓰인 레코드를 tail_intent로 알아채는 순서" height={505} />

복사본을 버린 읽는 프로세스는 자기 위치를 현재의 `tail`로 옮기고 유실 로그를 남긴다. 이때 링에 아직 남아 있는 체결도 함께 건너뛴다. 남은 레코드의 시작점을 찾아 복구하는 대신, 다음에 완료될 쓰기부터 읽는 단순한 정책을 택했다. 이 유실은 클라이언트에 별도 프레임으로 알리지 않는다. 연결을 끊지도 않으므로 클라이언트는 체결이 빠졌다는 것을 알 수 없다. 이 문제는 연결별 큐의 정책을 다룰 때 다시 나온다.

실제로 일어나게 해 봤다. 8,192바이트짜리 링에 초당 50건을 쓰게 하고, `gateway`를 `SIGSTOP`으로 4초 동안 멈췄다가 다시 돌렸다.[^9] 링에는 113건이 들어가므로 4초면 두 바퀴 가까이 덮어쓰인다. 다시 깨어난 `gateway`의 로그다.

```text
링에서 뒤처져 덮어쓰인 체결을 건너뛰었다
유실 225건: seq 172 다음에 398
```

첫 줄은 링에서 뒤처진 것을 감지했다는 로그다. 둘째 줄은 마지막으로 읽은 내부 번호 172와 다음 번호 398 사이의 225건을 세었다. 225건 모두의 바이트가 덮어써졌다는 뜻은 아니다. 현재 `tail`로 이동하면서 건너뛴 체결까지 포함한, 이 `gateway`가 읽지 못한 건수다.

쓰기 전에 `tail_intent`로 의도를 알리는 방식은 Agrona의 브로드캐스트 버퍼를 참고했다. Agrona는 메시징 라이브러리 Aeron에서도 사용한다.[^10]

## 링 버퍼에서 지켜야 할 조건

처음에는 쓰기 전후에 위치를 기록하고 복사 뒤에 검사하면 충분할 줄 알았다. 하지만 동시에 접근하는 메모리에서는 코드에 적힌 순서와 다른 코어에서 관측하는 순서가 다를 수 있다. 읽기 권한, 재시작, 길이 검사까지 함께 따져야 위 코드가 성립한다.

### 저장한 순서대로 보이지 않는다

먼저 쓰기 순서다. 코드에 `tail_intent` 저장을 바이트 쓰기보다 앞에 적어도 다른 코어가 같은 순서로 관측한다는 보장은 없다. 컴파일러의 최적화와 CPU의 메모리 처리 순서가 모두 관여한다. JavaScript에서도 Worker끼리 `SharedArrayBuffer`를 공유하면 `Atomics`로 동기화해야 하는 문제가 생긴다.

`Release` 저장만으로는 충분하지 않다. 이 저장과 적절히 동기화한 읽기는 저장보다 앞선 작업을 관측할 수 있지만, 여기서는 그 뒤에 올 바이트 쓰기와의 관계가 필요하다. 그래서 `tail_intent`를 올린 다음 `fence(Release)`를 두고, 읽는 프로세스는 바이트를 복사한 뒤 `fence(Acquire)`를 실행한다.

두 fence를 연결하는 것은 데이터 영역의 원자적 읽기와 쓰기다. 읽는 프로세스가 새로 덮어쓴 바이트를 하나라도 읽었다면, 쓰기 전의 Release fence와 읽기 후의 Acquire fence가 동기화된다. 그 뒤 `tail_intent`를 읽을 때는 해당 쓰기가 미리 알린 위치 이상을 보게 되어 복사본을 버릴 수 있다.[^11] Agrona도 의도를 저장한 뒤 release fence를 둔다.

### 읽기 전용 메모리에서 되는 연산이 따로 있다

`gateway`는 링을 읽기 전용으로 매핑한다. 잘못된 코드가 공유 영역을 수정하지 못하게 하려는 것이다. Rust 문서는 읽기 전용 메모리의 원자 연산에 제한을 둔다. 이 구현에서 사용하는 aarch64와 x86_64의 8바이트 이하 원자 값에는 `Relaxed` 읽기가 보장되지만, `Acquire` 읽기에 같은 보장이 있지는 않다.[^12] 그래서 모든 읽기를 `Relaxed`로 하고, 필요한 순서 보장은 `fence(Acquire)`로 얻는다.

### 죽었다 살아난 프로세스가 값을 줄인다

쓰는 프로세스가 `tail_intent`만 올리고 죽을 수도 있다. 다시 뜬 프로세스는 기존 파일의 `tail`부터 이어 쓰는데, 첫 레코드가 죽기 전의 것보다 작으면 새 위치가 기존 `tail_intent`보다 작아진다. 이를 그대로 저장하면 이전 쓰기와 겹쳐 복사 중이던 프로세스가 덮어쓰기를 놓칠 수 있다. `fetch_max`는 기존 값과 새 값 중 큰 값을 남겨 이 후퇴를 막는다. 앞의 `kill -9` 실험은 종료 지점이 이 구간에 걸린다는 보장이 없어서, 이 상태는 테스트에서 따로 만들었다. 링 파일의 `tail_intent`만 `tail`보다 4,000바이트 앞으로 고쳐 쓴 다음, 쓰는 프로세스를 다시 열어 레코드를 쓰게 하고 `tail_intent`가 줄어들지 않았는지 확인한다.[^13]

### 덮어쓰인 길이를 믿으면 영역 밖을 읽는다

레코드의 첫 4바이트도 덮어쓰이는 중일 수 있다. 이를 길이로 믿고 복사부터 하면 잘못된 길이로 메모리를 할당하거나 링 밖에 접근하려 할 수 있다. 덮어쓰기 검사는 복사 뒤에 있으므로, 그 검사에 도달하기 전에 막아야 한다. 위 코드는 길이가 최댓값 4,096바이트를 넘거나 링의 끝을 넘으면 복사하지 않고 유실로 처리한다. 테스트에서는 다음 레코드의 길이 칸을 최댓값 이하이면서 링의 끝을 넘는 값으로 고쳐 쓰고, 읽는 프로세스가 유실을 돌려주는지 확인했다.[^14]

### 버릴 값이라도 그렇게 읽으면 안 된다

가장 낯설었던 문제는 복사한 값을 버려도 잘못된 접근이 사라지지 않는다는 점이었다. 처음에는 평범한 메모리 복사로 읽은 뒤 덮어쓰기가 확인되면 버리려고 했다. 이 접근을 작은 코드로 옮겼다. 한 스레드는 64바이트를 계속 덮어쓰고, 다른 스레드는 같은 영역을 복사한 뒤 결과를 버린다. 새 크레이트의 `src/lib.rs`에 그대로 넣으면 돌아가는 전체 코드다.

```rust
#[cfg(test)]
mod tests {
    // 원시 포인터를 다른 스레드로 넘기려고 감싼다.
    struct Shared(*mut u8);
    unsafe impl Send for Shared {}

    #[test]
    fn copy_then_discard() {
        let bytes = Box::leak(Box::new([0u8; 64])).as_mut_ptr();
        let (for_writer, for_reader) = (Shared(bytes), Shared(bytes));
        let writer = std::thread::spawn(move || {
            let for_writer = for_writer;
            for round in 0..100u8 {
                for offset in 0..64 {
                    unsafe { for_writer.0.add(offset).write(round) };
                }
            }
        });
        let reader = std::thread::spawn(move || {
            let for_reader = for_reader;
            let mut copy = [0u8; 64];
            for _ in 0..100 {
                unsafe { std::ptr::copy_nonoverlapping(for_reader.0, copy.as_mut_ptr(), 64) };
            }
            // 복사본은 검사 뒤에 버릴 생각이었다.
            drop(copy);
        });
        writer.join().unwrap();
        reader.join().unwrap();
    }
}
```

이 코드는 일반 테스트에서는 통과했지만 Miri에서는 실패했다. Miri는 Rust 코드를 해석하며 데이터 경쟁 같은 정의되지 않은 동작을 검사하는 도구다.

```text
$ cargo test
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s

$ cargo +nightly miri test
error: Undefined Behavior: Data race detected between (1) non-atomic write on thread `unnamed-2` and (2) non-atomic read on thread `unnamed-3` at alloc40314
  --> src/lib.rs:23:26
   |
23 |                 unsafe { std::ptr::copy_nonoverlapping(for_reader.0, copy.as_mut_ptr(), 64) };
   |                          ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^ (2) just happened here
```

Rust에서는 한 스레드가 쓰고 있는 메모리를 다른 스레드가 원자적이지 않은 방법으로 읽는 것 자체가 정의되지 않은 동작이다. 읽은 값을 쓰는지 버리는지는 상관이 없다. 컴파일러는 그런 일이 없다고 가정하고 코드를 최적화하므로, 결과가 섞인 값 정도로 끝난다는 보장이 없다. 그래서 데이터 영역 전체를 원자 바이트의 배열(`&[AtomicU8]`)로 보고 한 바이트씩 원자적으로 읽고 쓰게 했다. `put`의 `slot.store(byte, Relaxed)`와 `read`가 부르는 `load`가 그 결과다.

2편에서는 읽는 프로세스가 없는 상태에서 63바이트 레코드를 링에 쓰는 데 30ns가 걸렸다. 읽는 프로세스의 복사 비용이나 여러 프로세스가 동시에 접근하는 비용은 포함하지 않은 값이다. 링이 빈 동안에는 기본 200마이크로초 간격으로 다시 확인하므로, 이 30ns만으로 전달 지연을 설명할 수도 없다.

### 검사 도구가 잡아 주는 것과 잡지 못하는 것

고친 코드도 Miri로 검사했다. Miri는 파일 `mmap`을 지원하지 않아서, 같은 읽기와 쓰기 코드를 힙 메모리 위에서 돌리는 테스트를 따로 뒀다. 스레드 2개가 레코드 2,000건을 주고받으며 한 스레드가 계속 덮어쓰는 테스트를 포함해 4개가 통과했다.

Miri가 어디까지 잡아 주는지는 코드를 일부러 망가뜨려 확인했다. 앞에서 본 비원자적 복사는 바로 잡아냈다. fence는 결과가 둘로 나뉘었다. 코드의 fence는 세 개다. `read`가 `tail`을 읽은 직후에 하나가 있고, 나머지 둘은 `tail_intent`와 관련된 `put`의 `fence(Release)`와 `read`의 복사 뒤 `fence(Acquire)`다. 세 개를 모두 지우면 덮어쓰기 테스트가 "레코드가 너무 짧다: 0바이트"로 실패한다. Miri는 `Relaxed` 읽기가 옛 값을 돌려주는 경우도 흉내 내는데, `tail`을 읽은 직후의 fence가 없으면 새 `tail`을 보고도 그 레코드의 바이트는 쓰기 전 값으로 읽을 수 있기 때문이다. 반면 그 fence는 남기고 `tail_intent`와 관련된 두 개만 지운 코드는 네 테스트를 모두 통과했다. 덮어쓰기를 알아채는 데 필요한 fence가 빠져도 이 테스트는 알려 주지 않는 것이다. 따라서 이 실행 결과만으로 순서 보장이 충분하다고 판단할 수는 없다. 원자 연산과 fence의 관계는 별도로 따져야 한다. 파일을 서로 다른 프로세스가 매핑한 경우 역시 이 힙 테스트의 검사 범위 밖이다. 실제 매핑에서는 운영체제가 같은 페이지를 공유하고, 대상 CPU의 원자 연산과 메모리 순서 보장이 프로세스 사이에도 적용된다는 전제에 의존한다.

## 링에서 비동기 런타임으로

`gateway`에서 링을 읽는 것은 비동기 런타임의 태스크가 아니고 전용 스레드다.[^15]

```rust
thread::spawn(move || {
    let mut reader = open(&path);
    let mut last_seq = None;
    loop {
        match reader.read() {
            Read::Empty => thread::sleep(poll),
            Read::Lost => eprintln!("링에서 뒤처져 덮어쓰인 체결을 건너뛰었다"),
            Read::Record(payload) => {
                let Ok(trade) = Trade::decode(payload.as_slice()) else {
                    eprintln!("Trade로 디코딩하지 못한 레코드를 버렸다");
                    continue;
                };
                if let Some(last) = last_seq {
                    report_gap(last, trade.seq);
                }
                last_seq = Some(trade.seq);
                match trade::to_message(&trade) {
                    Some((topic, body)) => hub.publish_blocking(topic, body),
                    None => eprintln!("본문을 만들 수 없는 체결을 버렸다: seq {}", trade.seq),
                }
            }
        }
    }
});
```

이 링에는 새 데이터가 왔다고 알려 주는 장치를 붙이지 않았다. 소켓처럼 런타임의 알림을 기다릴 수 없으므로, 읽는 위치를 직접 확인하다가 비어 있으면 `thread::sleep`으로 기본 200마이크로초를 쉰다. 이 호출은 스레드를 막기 때문에 tokio 워커 밖에서 실행한다. 비동기 타이머로 폴링하는 구현도 가능하지만, 여기서는 폴링과 디코딩을 전용 스레드 하나에 모았다.

폴링 간격을 길게 두면 체결을 발견하기까지 더 오래 기다릴 수 있다. 반대로 쉬지 않고 확인하면 CPU를 계속 사용한다. 간격에 따른 지연과 CPU 사용량은 4편에서 비교한다.

JSON 본문은 이 스레드에서 체결마다 한 번만 만든다. 그 종목을 구독한 연결이 1만 개여도 본문을 1만 번 만들지 않는다. 만든 본문은 `Arc<str>`에 담는다. `Arc`는 여러 곳에서 같은 데이터를 가리키게 해 주는 참조 카운터로, 복사하면 글자가 복사되지 않고 카운터만 1 늘어난다.

## 구독 색인

구독 색인은 체결을 보낼 연결을 찾는 데 쓴다. 연결별 상태와 topic별 구독 목록을 두 개의 표로 관리한다.[^16]

```rust
#[derive(Default)]
struct State {
    clients: HashMap<u64, Client>,
    index: HashMap<String, Vec<(u64, Arc<str>)>>,
}
```

`index`는 topic마다 연결 번호와 구독 id의 쌍을 보관한다. 같은 연결에서 한 종목을 두 번 구독하면 항목도 두 개 생긴다. 발행할 때 이 목록을 돌며 각 구독에 체결을 보내고, 구독 id는 `MESSAGE`의 `subscription` 헤더에 넣는다.

구독과 해지가 들어올 때는 표를 고치고, 체결이 올 때는 구독 목록을 읽어야 한다. 연결마다 실행되는 태스크가 직접 접근하면 동기화가 필요하다. 여기서는 표를 태스크 하나가 소유하고, 연결 태스크와 링을 읽는 스레드가 다음 명령만 보내게 했다.[^17]

```rust
enum Command {
    Connect { conn: u64, queue: mpsc::Sender<Outgoing>, kick: oneshot::Sender<()> },
    Subscribe { conn: u64, id: String, destination: String, receipt: Option<String> },
    Unsubscribe { conn: u64, id: String, receipt: Option<String> },
    Disconnect { conn: u64 },
    Publish { topic: String, body: Arc<str> },
}
```

<LiveDemo src="/demos/websocket-trade-server-rust-implementation/index.html?view=hub" title="연결 태스크와 링을 읽는 스레드는 명령만 보내고, 색인은 hub 태스크 하나가 고친다" height={364} />

hub 태스크는 채널에서 명령을 하나씩 꺼내 처리한다. 다른 태스크가 표를 직접 수정할 수 없으므로 표 자체에는 잠금이 필요 없다. 상태 변경을 한곳으로 모은 구조이며, 명령을 주고받는 채널의 동기화 비용은 남는다.

### 구독 확인과 첫 체결의 순서

2편에서는 구독 확인(`RECEIPT`)이 그 구독의 첫 `MESSAGE`보다 먼저 왔다. 이 순서를 지키려고 구독 등록과 확인 응답을 같은 명령 안에서 처리한다.[^18]

```rust
fn subscribe(&mut self, conn: u64, id: String, destination: String, receipt: Option<String>) {
    let Some(client) = self.clients.get_mut(&conn) else {
        return;
    };
    let id: Arc<str> = id.into();
    if let Some(old) = client.subs.insert(id.clone(), destination.clone()) {
        self.unindex(conn, &id, &old);
    }
    self.index.entry(destination).or_default().push((conn, id));
    // 색인에 올린 바로 이 자리에서 RECEIPT를 큐에 넣는다. 이후 발행분은 항상 그 뒤에 쌓인다.
    if let Some(receipt) = receipt {
        self.deliver(conn, Outgoing::Receipt { receipt_id: receipt, message: "subscribe success" });
    }
}
```

새 구독을 색인에 올린 직후, 같은 명령 안에서 `RECEIPT`를 연결의 큐에 넣는다. 그 사이에 발행 명령이 끼어들지 못하므로 이후 체결은 확인 응답 뒤에 쌓인다. 해지할 때는 색인에서 먼저 뺀 뒤 확인 응답을 넣는다. 이미 큐에 있던 체결은 응답보다 앞에 있고, 이후 발행분은 해지한 구독으로 가지 않는다. 명령의 직렬 처리와 연결별 FIFO 큐를 함께 사용해 이 순서를 지킨다.

### hub 하나가 처리하는 데 걸리는 시간

모든 체결을 hub 하나가 차례로 처리하므로, 체결 한 건을 큐에 나눠 넣는 동안에는 다음 체결도 구독 요청도 기다린다. 이 구간이 얼마나 걸리는지 hub만 떼어 쟀다.[^19] 연결 N개가 같은 topic을 구독하게 하고, 그 topic에 체결 한 건을 발행한 직후 구독자가 하나뿐인 다른 topic에 한 건을 더 발행한다. hub는 명령을 차례로 처리하므로, 둘째 건이 도착한 때는 첫째 건을 큐 N개에 다 넣은 뒤다. 발행부터 그때까지의 시간을 200번 재서 중앙값을 냈고, 같은 측정을 세 번 반복했다.

조건은 두 가지를 바꿨다. 하나는 발행 사이의 간격이다. 쉬지 않고 연달아 발행할 때와, 초당 15건의 평균 간격인 67ms를 쉬고 발행할 때를 쟀다. 다른 하나는 큐에서 받는 태스크다. 큐를 들고만 있을 때와, 실제 서버의 연결 태스크처럼 큐마다 `recv`에서 기다리는 태스크를 띄웠을 때를 쟀다. 기다리는 태스크가 있으면 hub는 큐에 넣을 때마다 그 태스크를 깨운다. 이 태스크는 받은 것을 버릴 뿐 소켓에 쓰지는 않는다.

| 구독한 연결 수 | 연달아 발행, 큐만 | 연달아 발행, 기다리는 태스크 | 67ms 간격, 큐만 | 67ms 간격, 기다리는 태스크 |
| -------------- | ----------------- | ---------------------------- | --------------- | -------------------------- |
| 100            | 0.01ms            | 0.03ms                       | 0.10ms          | 0.14ms                     |
| 1,000          | 0.02ms            | 0.17ms                       | 0.48ms          | 0.99ms                     |
| 10,000         | 0.30ms            | 1.48ms                       | 4.47ms          | 8.69ms                     |

표의 값은 세 번 가운데 중간 값이다. 연결 1만 개 행의 세 번은 왼쪽 열부터 0.29ms에서 0.30ms, 1.47ms에서 1.53ms, 4.46ms에서 4.63ms, 8.68ms에서 8.83ms였다.

연결 1만 개 행의 맨 왼쪽 열만 보면 큐 하나에 넣는 데 30ns가 걸린다. 하지만 이 값은 hub가 쉴 틈 없이 같은 일을 반복할 때의 하한이다. 기다리는 태스크를 깨우는 일까지 하면 5배가 되고, 67ms를 쉬었다가 발행하면 15배, 두 조건이 겹치면 29배가 된다. 4편에서 기본 부하로 쓰는 초당 15건에 가까운 조건은 맨 오른쪽 열이다. 이 맥에서 연결 1만 개가 한 종목을 구독할 때 hub가 체결 한 건을 배분하는 시간은 0.3ms보다 9ms에 가깝다.

쉬었다가 발행할 때 느려지는 이유를 좁혀 보려고, tokio를 스레드 하나로만 돌리는 설정(`current_thread`)에서 67ms를 잠 대신 빈 루프로 기다리게 해 봤다. 연결 1만 개에 큐만 있는 조건에서, 잠들었을 때는 세 번 모두 4.3ms에서 4.4ms였고 빈 루프로 기다렸을 때는 세 번 모두 0.63ms에서 0.64ms였다. 느려지는 원인은 흐른 시간보다 스레드가 잠들었다 깨어난 데 있다. 잠든 사이에 코어의 캐시나 클럭 상태가 달라지는 것으로 짐작하지만 거기까지는 확인하지 않았다.

어느 열에도 소켓에 쓰는 비용은 들어 있지 않다. 그래서 이 값을 2편의 TCP `send` 1,915ns와 나란히 놓고 비교하지는 않는다. 연결 태스크가 소켓에 쓰는 일까지 포함한 서버 전체의 지연은 4편에서 잰다.

hub의 처리 속도보다 입력이 빠르면 어떻게 될까. hub는 명령을 1,024칸짜리 채널로 받는다. 링을 읽는 스레드의 `publish_blocking`은 이 채널이 차면 빈칸이 생길 때까지 기다린다.[^20] 그동안 `feed`는 계속 쓰므로 뒤처진 체결은 링에서 덮어쓰일 수 있다. 구독과 해지도 같은 채널을 사용하므로 발행이 밀리면 이 요청들도 늦어진다.

## 연결별 큐와 읽지 않는 클라이언트

체결이 오면 hub는 구독 목록을 돌며 연결마다 하나씩 있는 큐에 메시지를 넣는다.[^21]

```rust
fn publish(&mut self, topic: &str, body: Arc<str>) {
    let Some(targets) = self.index.get(topic) else {
        return;
    };
    let mut full = Vec::new();
    for (conn, id) in targets {
        let Some(client) = self.clients.get(conn) else {
            continue;
        };
        let message = Outgoing::Message { subscription: id.clone(), body: body.clone() };
        if let Err(TrySendError::Full(_)) = client.queue.try_send(message) {
            full.push(*conn);
        }
    }
    for conn in full {
        self.drop_slow(conn);
    }
}
```

`try_send`는 큐에 빈칸이 없으면 기다리지 않고 실패한다. hub가 느린 연결의 큐가 빌 때까지 기다리면 다른 연결로의 발행도 멈추므로, 가득 찬 큐를 발견하면 해당 연결을 제거한다.

<LiveDemo src="/demos/websocket-trade-server-rust-implementation/index.html?view=slow" title="큐가 가득 찬 연결만 끊고 나머지 연결로의 발행은 계속한다" height={427} />

연결별 큐는 1,024칸이다. 이 안에서는 체결을 쌓아 두고, 더 넣을 수 없으면 연결을 끊는다. 누적 거래량처럼 다음 프레임에 갱신된 값이 오는 항목과 달리, 체결 목록은 프레임 하나가 한 줄이다. 중간 체결을 조용히 버리면 그 줄이 빠진다. `message-id`도 큐에서 꺼낸 뒤에 붙이므로, 버린 체결이 있었다는 사실은 번호에 드러나지 않는다.

연결을 끊으면 적어도 클라이언트가 정상 수신이 중단됐음을 알 수 있다. 하지만 다시 연결한다고 빠진 체결이 돌아오지는 않는다. 이 버전에는 과거 체결 재전송이나 목록 재조회가 없으므로, 클라이언트가 재접속 전후의 목록을 완전한 기록으로 취급해서는 안 된다.

이 기준을 서버 전체에서 지키지는 못했다. `gateway`가 링에서 뒤처져 건너뛴 체결은 연결이 유지된 채로 빠지고, `feed`가 다시 뜨면 누적값이 0으로 돌아가는데도 클라이언트에는 아무 표시가 가지 않는다. 읽지 않는 연결 하나는 끊어서 알리면서, 모든 연결이 함께 잃는 체결은 알리지 않는 것이다. `gateway`는 `Read::Lost`와 내부 번호의 건너뜀으로 유실이 있었다는 것을 알지만, 읽지 못한 레코드가 어느 종목의 체결이었는지는 알지 못한다. 그래서 알리려면 모든 연결에 알려야 하는데, 이 글의 서버는 로그만 남기고 이후 저장소도 횟수를 세는 데서 멈췄다.[^22] 체결 목록이 빠짐없어야 하는 화면이라면, 큐가 찬 연결을 끊는 것보다 이 구간의 유실을 알리는 일이 먼저다.

버리는 편이 맞는 화면도 있다. 현재가만 보여 주는 화면이라면 밀린 체결을 차례로 보내는 것보다 가장 최근 체결 하나를 보내는 편이 낫다. 이 글의 서버에는 그런 장치가 없고, 이후 저장소에는 고른 topic에만 쓰는 최신 우선 정책을 더했다. 큐에 64건(기본값) 이상 밀린 구독은 칸 하나에 가장 최근 체결만 남기고 그 앞의 체결은 건너뛴다. 개인 topic은 목록에 넣어도 이 정책을 쓰지 않는다. 주문 생성처럼 뒤의 이벤트로 대신할 수 없는 이벤트가 사라지기 때문이다.[^23] 과부하에서 끊기 정책이 어떤 결과를 내는지는 4편에서 다룬다.

### 끊기기까지 걸리는 시간

연결 10개 중 1개를 구독만 하고 읽지 않게 해 차단 시점을 확인했다.[^24] 연결마다 초당 약 920건의 프레임을 보내는 부하로 세 번 돌렸고, 체결을 쓰기 시작한 지 2.70초, 2.73초, 2.79초 뒤에 다음 로그가 찍혔다.

```text
느린 클라이언트 차단: conn 2
```

이 2.7초는 두 구간으로 나뉜다. 실행하는 동안 `netstat`으로 커널 버퍼에 쌓인 양을 20ms마다 읽었다. `gateway`의 송신 버퍼와 클라이언트의 수신 버퍼를 더한 값은 1.6초까지 늘다가 약 55만 8천 바이트에서 멈췄다. 커널이 더 받아 주지 않으면 쓰기 태스크의 `send`가 끝나지 않고, 그때부터 체결은 연결별 큐에 쌓인다. 초당 920건이면 큐 1,024칸은 1.1초에 찬다. 버퍼가 멈춘 뒤 연결이 끊기기까지 걸린 시간도 세 번 모두 1.1초에서 1.2초였다.

| 실행 | 초당 프레임 | 버퍼가 멈춘 시각 | 멈춘 크기     | 끊긴 시각 | 멈춘 뒤 끊기기까지 | 큐 1,024칸이 차는 시간 |
| ---- | ----------- | ---------------- | ------------- | --------- | ------------------ | ---------------------- |
| 1    | 935건       | 1.58초           | 558,072바이트 | 2.70초    | 1.13초             | 1.10초                 |
| 2    | 930건       | 1.61초           | 557,637바이트 | 2.73초    | 1.13초             | 1.10초                 |
| 3    | 914건       | 1.59초           | 557,857바이트 | 2.79초    | 1.20초             | 1.12초                 |

나머지 9개 연결은 세 번 모두 끊기지 않았고, 측정 구간에 쓴 체결을 한 건도 빠짐없이 받았다. 둘째 실행에서는 9개 연결이 받아야 할 프레임 66,933건이 모두 도착했다. 읽지 않는 연결을 10개로 늘렸을 때 나머지 연결의 지연이 달라지는지는 4편에서 확인한다.

체결이 드문 종목에서는 같은 과정이 훨씬 길게 늘어난다. 초당 평균 15건이 오는 종목 하나를 구독한 뒤 읽지 않는 연결을 만들었다.[^25] 5초마다 `netstat`으로 확인한 커널 버퍼는 110초쯤까지 늘다가 596,214바이트에서 더 늘지 않았고, 연결은 `gateway`가 체결을 읽기 시작한 지 181초 뒤에 끊겼다. 초당 14.9건으로 큐 1,024칸을 채우는 데는 69초가 걸리므로, 버퍼가 멈춘 110초에 더하면 179초다. 차단 직전에는 약 60만 바이트의 커널 버퍼와 체결 1,024건의 큐가 쌓인 상태였다.

체결이 들어오지 않으면 큐가 차서 끊기는 조건도 발생하지 않는다. heartbeat는 큐를 거치지 않고 쓰기 태스크가 타이머에 맞춰 보낸다. 이 버전은 상대의 heartbeat가 끊겼는지 검사하지 않고, 소켓 쓰기에도 기한을 두지 않는다. 따라서 큐가 비어 있다는 것만으로 상대가 정상적으로 읽고 있다고 판단할 수 없다. 이후 저장소에는 쓰기 한 번의 기한을 정하는 `--write-timeout-ms` 옵션을 더했다. 기본값은 꺼져 있으며, 켜면 쓰기가 기한 안에 끝나지 않을 때 연결을 닫는다.[^26]

### 순번을 매기는 곳

큐에서 메시지를 꺼내 프레임으로 만드는 것은 각 연결의 태스크다.[^27]

```rust
// message-id의 seq는 이 연결로 실제 나가는 순서대로 여기서만 매긴다.
let mut seq: u64 = 0;
loop {
    let text = tokio::select! {
        outgoing = outgoing.recv() => match outgoing {
            Some(Outgoing::Receipt { receipt_id, message }) => stomp::receipt(&receipt_id, message),
            Some(Outgoing::Message { subscription, body }) => {
                seq += 1;
                stomp::message(&format!("{connection_id}-{seq}"), &subscription, &body)
            }
            None => return,
        },
        _ = beat.tick() => "\n".to_string(),
    };
    if writer.send(Message::text(text)).await.is_err() {
        return;
    }
}
```

`tokio::select!`는 여러 비동기 작업을 기다리다가 준비된 하나를 처리한다. 여기서는 큐에서 메시지를 받거나 타이머가 울리기를 기다린다. 메시지를 받으면 프레임을 만들고, 타이머가 선택되면 heartbeat인 줄바꿈을 보낸다. `writer.send`가 끝나야 다음 반복으로 가므로, 소켓 쓰기가 막힌 동안에는 heartbeat도 함께 기다린다.

`message-id`는 연결의 쓰기 루프 한곳에서 증가시킨다. 큐에서 꺼낸 `MESSAGE`마다 하나씩 번호를 붙여, 프레임을 보내려고 시도하는 순서와 맞춘 것이다. 그다음 `send`가 실패할 수 있으므로 번호를 붙였다는 사실이 전달 완료를 보장하지는 않는다. hub에서 연결별 번호를 매겨도 FIFO 순서를 지킬 수 있지만, 여기서는 프레임 조립과 번호 관리를 쓰기 태스크에 모았다. 링에서 건너뛴 체결은 이 루프에 도달하지 않으므로 번호에 빠짐이 생기지 않는다.

`Arc<str>`에 담은 JSON 본문은 hub와 연결별 큐 사이에서 공유한다. 큐마다 본문 전체를 복사하는 대신 참조를 복제하고, 프레임을 조립할 때 헤더와 본문을 하나의 문자열로 합친다. 이 구현에서는 그때 연결마다 본문이 복사된다. 헤더가 서로 다르더라도 본문을 별도 버퍼로 공유하는 설계는 가능하지만, 여기서는 문자열 하나로 조립해 기존 웹소켓 API에 넘겼다.

## 캡처한 프레임과의 대조

이렇게 만든 서버가 내보내는 프레임은 다음과 같다. 값은 `feed`가 임의로 만든 것이다.

```text
MESSAGE
message-id:00000000-0000-4000-8000-000000000000-1
subscription:0
content-length:248
content-type:application/json

{"code":"A005930","dt":"2026-11-19T16:07:36Z","currency":"KRW","exchange":"krx","session":"REGULAR","base":70000,"close":69900,"volume":9,"tradeType":"SELL","changeType":"DOWN","tradingStrength":90.43,"cumulativeVolume":9,"cumulativeAmount":629100}^@
```

이 프레임을 실제 캡처와 비교하려고 헤더 순서, 본문의 키와 자료형, 응답의 선후 관계를 추출했다. 같은 추출기를 직접 만든 서버의 캡처에도 돌려 결과를 대조했다.

<LiveDemo src="/demos/websocket-trade-server-rust-implementation/index.html?view=contract" title="실제 캡처와 직접 만든 서버의 프레임 모양을 같은 추출기로 비교하는 과정" height={472} />

추출기는 인증 헤더와 기기 식별자를 제거하거나 대체하고, 시세에서는 자료형과 자릿수 등을 추린다. 결과물에는 클라이언트가 보낸 프레임 56개(연결 1, 구독 31, 해지 17, heartbeat 7)와 전송 시점도 들어 있다. 재생 클라이언트는 이 시점을 기준으로 같은 구독과 해지를 예약한다. 타이머와 실행 환경에 따라 실제 간격은 조금 달라질 수 있다. 탭 두 개를 열고 닫으며 받은 캡처여서 구독과 해지가 섞인 약 37초짜리 시나리오다.

비교 결과는 74개 항목 중 59개가 같고 15개가 달랐다. 다른 15개는 다음 네 종류다.

| 다른 항목             | 실제 캡처                           | 직접 만든 서버           | 다른 이유                 |
| --------------------- | ----------------------------------- | ------------------------ | ------------------------- |
| 압축 협상             | `permessage-deflate`                | 없음                     | 압축을 구현하지 않았다    |
| 건수와 초당 메시지 수 | 국내 1,211건, 미국 26건             | 국내 1,743건, 미국 453건 | 체결을 임의로 만든다      |
| 값의 자릿수와 어휘    | 체결강도 19자리, 미국 종목은 `UP`만 | 5자리, `UP`과 `DOWN`     | 체결을 임의로 만든다      |
| 시각                  | heartbeat 간격 4,879~5,123ms        | 4,999~5,001ms            | 측정할 때마다 다른 값이다 |

이 재생에서 헤더의 이름과 순서, 본문의 키와 순서, 자료형, `message-id`의 형식과 연속성은 같았다. 구독 확인이 첫 체결보다 먼저 오고 해지 확인 뒤에는 해당 구독의 체결이 오지 않는 순서, NUL로 끝나는 형식도 일치했다. 다만 압축 협상과 값의 자릿수부터 차이가 있으므로 두 서버를 구별할 수 없다고 말할 수는 없다. 확인한 것은 이 시나리오에서 추출기가 검사한 항목들의 일치 여부다.

이 비교로 원래 서버의 내부 구조를 알 수는 없다. 공유 메모리 사용 여부나 프로세스 수, 과부하 정책은 별개의 문제다. 여기서 만든 구조가 관측한 프레임 형식과 구독 처리 순서의 일부를 재현할 수 있다는 데까지 확인했다.

## 뒤처졌을 때 버리는 범위

`feed`는 읽는 프로세스를 기다리지 않고 링을 덮어쓴다. 링을 읽는 스레드는 hub의 명령 채널이 차면 기다린다. hub는 연결별 큐가 차면 그 연결을 제거한다. 같은 서버 안에서도 밀린 데이터를 처리하는 방법이 구간마다 다르다. 이 가운데 클라이언트가 알 수 있는 것은 연결이 끊기는 마지막 경우뿐이다.

이 구조에서는 `feed`를 다시 띄워도 기존 웹소켓 연결을 유지할 수 있었고, 읽지 않는 연결 하나를 나머지 연결과 분리해 끊을 수 있었다. 대신 링에서 뒤처지면 체결을 건너뛰고도 그 사실을 클라이언트에 알리지 않으며, 재접속해도 빠진 체결을 복구하지 못한다. 연결을 계속 유지하는 것만으로는 체결 목록의 완전성을 보장할 수 없었다. 다음 편에서는 연결을 1만 개로 늘려 어디서부터 밀리는지, 느린 연결이 다른 연결의 지연에 얼마나 영향을 주는지 살펴본다.

[^1]: 다음 순서로 다시 돌릴 수 있다. `feed --rate 20`과 `gateway`를 띄우고 [yceffort/ws-trade-server `ad576ce` `examples/watch-seq.js`](https://github.com/yceffort/ws-trade-server/blob/ad576ce552d30f01f7b44f6f737cb8c997552a0b/examples/watch-seq.js)로 삼성전자 체결을 구독한다. 4.5초 뒤에 `feed`를 `kill -9`로 죽이고, 3초 뒤에 같은 명령으로 다시 띄운다.

[^2]: [yceffort/ws-trade-server `86ffa4d` `examples/trade_bytes.rs`](https://github.com/yceffort/ws-trade-server/blob/86ffa4de453a102dc84e1a46d90188c8a8da1124/examples/trade_bytes.rs). 기준 커밋 뒤에 더한 예제이고, 기준 커밋에 넣어도 그대로 컴파일된다. 체결의 값을 난수로 만들기 때문에 실행할 때마다 크기가 조금씩 달라진다. 세 번 더 돌렸을 때 protobuf는 62바이트에서 64바이트, JSON 본문은 249바이트에서 250바이트였다.

[^3]: [Protocol Buffers의 인코딩 문서](https://protobuf.dev/programming-guides/encoding/). 태그는 `(field_number << 3) | wire_type`을 가변 길이 정수로 인코딩한다.

[^4]: [yceffort/ws-trade-server `47563840` `proto/feed.proto` L39-L44](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/proto/feed.proto#L39-L44)

[^5]: [yceffort/ws-trade-server `47563840` `src/trade.rs` L125-L139](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/src/trade.rs#L125-L139)

[^6]: `feed --ring ring --capacity 8192 --symbols kr:A005930 --rate 50`을 띄웠다가 2.6초 뒤에 종료하고 읽으면 같은 모양이 나온다. 초당 50건이면 그사이에 한 바퀴(113건)를 조금 넘겨 쓴다. 값은 실행마다 다르다.

[^7]: [yceffort/ws-trade-server `47563840` `src/ring.rs` L113-L127](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/src/ring.rs#L113-L127)

[^8]: [yceffort/ws-trade-server `47563840` `src/ring.rs` L148-L185](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/src/ring.rs#L148-L185)

[^9]: 앞의 덤프와 같은 `feed` 명령에 `gateway --ring ring`을 붙이고, `gateway`에 `kill -STOP`을 보낸 4초 뒤에 `kill -CONT`를 보낸다.

[^10]: [aeron-io/agrona `2.2.4` `BroadcastTransmitter.java` L129-L133](https://github.com/aeron-io/agrona/blob/6cccef42c620a117da1fa0a8d2d6fb80a163821e/agrona/src/main/java/org/agrona/concurrent/broadcast/BroadcastTransmitter.java#L129-L133). `signalTailIntent`가 값을 저장한 뒤 `VarHandle.releaseFence()`를 부른다.

[^11]: [Rust 1.95.0 표준 라이브러리, std::sync::atomic::fence의 Fence-fence 절](https://doc.rust-lang.org/1.95.0/std/sync/atomic/fn.fence.html#fence---fence). Release fence 뒤의 원자적 쓰기를 Acquire fence 앞의 원자적 읽기가 관측할 때 두 fence가 동기화된다.

[^12]: [Rust 1.95.0 표준 라이브러리, std::sync::atomic의 Atomic accesses to read-only memory 절](https://doc.rust-lang.org/1.95.0/std/sync/atomic/index.html#atomic-accesses-to-read-only-memory)

[^13]: [yceffort/ws-trade-server `47563840` `tests/ring.rs` L118-L133](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/tests/ring.rs#L118-L133)

[^14]: [yceffort/ws-trade-server `47563840` `tests/ring.rs` L77-L90](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/tests/ring.rs#L77-L90)

[^15]: [yceffort/ws-trade-server `47563840` `src/bridge.rs` L13-L36](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/src/bridge.rs#L13-L36)

[^16]: [yceffort/ws-trade-server `47563840` `src/hub.rs` L31-L35](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/src/hub.rs#L31-L35)

[^17]: [yceffort/ws-trade-server `47563840` `src/hub.rs` L11-L17](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/src/hub.rs#L11-L17)

[^18]: [yceffort/ws-trade-server `47563840` `src/hub.rs` L94-L107](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/src/hub.rs#L94-L107)

[^19]: [yceffort/ws-trade-server `7e56252` `examples/hub_fanout.rs`](https://github.com/yceffort/ws-trade-server/blob/7e56252350941587c55eea5848f571d19ceaae72/examples/hub_fanout.rs)를 `cargo run --release --example hub_fanout -- 0`과 `-- 67000`으로 돌렸다. 인자는 발행 사이에 쉬는 시간(마이크로초)이다. 잠과 빈 루프의 비교는 [`examples/hub_idle.rs`](https://github.com/yceffort/ws-trade-server/blob/7e56252350941587c55eea5848f571d19ceaae72/examples/hub_idle.rs)로 했다. 두 예제는 기준 커밋 뒤에 더했고, 기준 커밋에 넣어도 그대로 컴파일된다. 2026년 12월 3일에 쟀다.

[^20]: [yceffort/ws-trade-server `47563840` `src/hub.rs` L82-L85](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/src/hub.rs#L82-L85). 채널의 크기 1,024는 같은 파일 L39에서 정한다.

[^21]: [yceffort/ws-trade-server `47563840` `src/hub.rs` L122-L139](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/src/hub.rs#L122-L139)

[^22]: [yceffort/ws-trade-server `ea6d424` `src/bridge.rs` L67-L70](https://github.com/yceffort/ws-trade-server/blob/ea6d424b8a6f0fb90b7b35f12b65418cc811c9a9/src/bridge.rs#L67-L70). `ring_overruns` 카운터를 올리고 넘어간다.

[^23]: [yceffort/ws-trade-server `ea6d424` `src/hub/state.rs` L89-L105](https://github.com/yceffort/ws-trade-server/blob/ea6d424b8a6f0fb90b7b35f12b65418cc811c9a9/src/hub/state.rs#L89-L105). 개인 topic을 빼는 이유는 같은 커밋의 [`src/hub.rs` L162-L164](https://github.com/yceffort/ws-trade-server/blob/ea6d424b8a6f0fb90b7b35f12b65418cc811c9a9/src/hub.rs#L162-L164) 주석에 있다. 기본값은 꺼져 있어서, 켜지 않으면 이 글의 서버처럼 큐가 찬 연결을 끊는다.

[^24]: 고정 커밋 `47563840`의 `gateway`를 기본값으로 띄우고 `loadgen --connections 10 --stalled 1 --probes 9 --rate 304 --warmup 1 --seconds 8`을 돌렸다. `loadgen`은 종목 3개의 체결을 링에 직접 쓰고, 시각은 `loadgen`이 쓰기를 시작한 때부터 쟀다. 커널 버퍼는 `netstat -an -p tcp`가 보여 주는 Recv-Q와 Send-Q를 그 포트를 쓰는 소켓 전부에서 더한 값이다. 2026년 12월 3일에 쟀다.

[^25]: 고정 커밋 `47563840`의 `gateway`를 기본값으로 띄우고 `loadgen --connections 2 --stalled 1 --probes 1 --symbols kr:A005930 --rate 15 --warmup 1 --seconds 260`으로 돌렸다. 읽지 않는 연결 1개와 받은 체결을 세는 연결 1개다. 받은 체결을 세는 연결은 측정 구간 260초 동안 3,869건을 하나도 빠짐없이 받았다. 같은 Apple M5 맥에서 2026년 11월 25일에 쟀다.

[^26]: [yceffort/ws-trade-server `ea6d424` `src/connection/write.rs` L66-L72](https://github.com/yceffort/ws-trade-server/blob/ea6d424b8a6f0fb90b7b35f12b65418cc811c9a9/src/connection/write.rs#L66-L72)

[^27]: [yceffort/ws-trade-server `47563840` `src/connection.rs` L125-L142](https://github.com/yceffort/ws-trade-server/blob/47563840775daf4ac94ab106452730e7beac9a28/src/connection.rs#L125-L142)
