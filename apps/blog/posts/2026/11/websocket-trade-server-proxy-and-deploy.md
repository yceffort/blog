---
title: '프록시와 배포는 <em>웹소켓 연결</em>에 무슨 일을 하는가'
tags:
  - networking
  - backend
  - kubernetes
published: false
date: 2026-11-20 13:00:00
series: '증권 체결 웹소켓 서버 만들기'
seriesOrder: 5
description: '리버스 프록시, 로드 밸런서, 메시지 브로커, 배포가 웹소켓 서버에서 API 서버와 어떻게 다르게 동작하는지 정리하고, nginx의 502와 60초 끊김, 연결 수 한도의 503, SIGTERM을 받은 서버의 종료 과정을 저장소의 코드로 직접 확인한다'
---

Node.js 서버 앞에 쓰던 nginx 설정을 그대로 웹소켓에 쓰면 업그레이드 요청에 101 대신 502가 돌아온다. 설정을 고쳐 연결을 맺어도 60초 동안 아무것도 오가지 않으면 nginx가 연결을 끊는다. SIGTERM을 받은 서버가 연결을 직접 닫지 않으면 클라이언트는 프로세스가 강제로 종료될 때까지 붙어 있다가 끊긴다. 브라우저와 같은 `WebSocket` API로 받으면 세 경우 모두 닫힘 코드 1006으로 끝난다.

[증권 체결 웹소켓 서버 만들기](/series/websocket-trade-server) 시리즈의 앞 편들은 서버 기계 한 대 안에서 일어나는 일을 다뤘다. 실제 서비스에서는 gateway와 브라우저 사이에 프록시와 로드 밸런서가 있고, gateway는 배포 때마다 종료됐다가 다시 실행된다. 다섯 번째 편인 이 글에서는 Node.js로 만든 API 서버를 nginx 뒤에 띄우고 배포해 본 경험을 전제로, 리버스 프록시, 로드 밸런서, 메시지 브로커, 배포가 웹소켓 서버에서 어떻게 달라지는지 정리한다. 그다음 저장소의 코드와 이 맥에 설치한 nginx로 웹소켓 연결에 생기는 일을 직접 확인한다.[^1]

> 측정 환경: Apple M5(10코어) macOS, nginx 1.29.7(Homebrew), Node.js 24.20.0. gateway와 feed는 저장소의 커밋 `5270364`를 release로 빌드했고, 연결은 모두 루프백이다. 클라이언트는 Node.js 24에 내장된 `WebSocket`으로 만들었고, 아래 출력에서는 각 줄 앞의 Unix 시각을 뺐다.

## Table of Contents

## 먼저 알아 둘 개념

[2편](/2026/11/websocket-trade-server-path-and-os-basics#체결-한-건이-지나는-길)에서 정리했듯 웹소켓 서버는 상태를 가진 연결을 다룬다. 연결은 몇 시간씩 이어지고, 서버는 그동안 연결마다 구독한 종목과 다음 `message-id`를 자기 메모리에 보관한다. 이 차이 때문에 Node.js API 서버에서 익숙한 네 가지가 웹소켓 서버에서는 다르게 동작한다.

**리버스 프록시**는 클라이언트의 요청을 대신 받아 뒤의 서버로 넘기는 서버다. 443 포트에서 HTTPS를 받은 nginx가 3000 포트의 Node.js로 넘기는 구성이 대표적이다. 이때 프록시에서 암호화를 풀고 뒤의 서버로는 평문을 넘기는 것을 TLS 종료라고 한다. `wss://`로 들어오는 웹소켓도 같은 구성으로 받는다. 다만 웹소켓 연결을 맺고 오래 유지하려면 설정 두 가지를 챙겨야 한다. 연결을 웹소켓으로 바꾸자는 헤더를 뒤의 서버까지 넘겨야 하고, 오래 조용한 연결을 끊지 않도록 해야 한다. 내 저장소에도 gateway 앞에서 TLS를 종료하는 프록시가 있고, Node.js와 `ws` 라이브러리로 만들었다.

**로드 밸런서**는 같은 서버 여러 대에 들어오는 연결을 나눠 주는 장치이고, 이렇게 서버 수를 늘려 처리량을 키우는 것을 수평 확장이라고 한다. Node.js의 `cluster` 모듈도 한 기계 안에서 비슷한 일을 한다. 주 프로세스가 포트에서 새 연결을 받아 워커 프로세스들에게 돌아가며 나눠 준다.[^2] API 서버라면 요청마다 다른 서버로 가도 문제가 없지만, 웹소켓은 연결을 맺을 때 한 번 나뉜 뒤 몇 시간 동안 같은 서버에 붙어 있다. 그래서 서버를 새로 늘려도 이미 맺은 연결은 옮겨 가지 않고, 새 서버는 새로 들어오는 연결만 받는다.

**메시지 브로커**는 중간에서 메시지를 받아 다른 서버들에 전달해 주는 서버다. 웹소켓 서버 A와 B가 있고, 양쪽에 삼성전자를 구독한 사용자가 있다고 해 보자. 삼성전자 체결이 A에만 들어오면 A는 자기에게 연결된 사용자에게만 보낼 수 있다. B에 연결된 사용자도 받으려면 B에도 그 체결을 전달해야 한다. 로드 밸런서는 사용자의 연결을 나눠 줄 뿐, 서버끼리 체결을 전달해 주지는 않는다.

Socket.IO에서도 같은 문제가 생긴다. 기본 설정으로는 서버 A에서 전체 사용자에게 이벤트를 보내도 A에 연결된 사용자만 받는다. B는 A에서 무슨 이벤트가 생겼는지 알지 못한다. 이때 각 서버에 Redis 어댑터를 붙이면, A가 보낸 이벤트를 Redis를 통해 B도 받아 자기에게 연결된 사용자에게 보낼 수 있다.[^3] 어댑터는 Socket.IO와 Redis를 이어 주는 코드이고, Redis가 서버 사이에서 메시지를 전달하는 브로커 역할을 한다.

이 시리즈에서는 feed가 만든 체결을 여러 gateway에 전달해야 한다. 같은 기계 안에서는 별도의 브로커를 띄우는 대신, 프로세스들이 함께 볼 수 있는 메모리에 체결을 써 두는 방법을 쓴다. feed가 체결을 쓰면 gateway가 그곳에서 읽는다. 메모리 크기는 고정해 두고, 끝까지 쓰면 맨 앞으로 돌아가 오래된 내용을 덮어쓴다. 이렇게 순환하며 쓰는 공간을 링 버퍼(원형 버퍼)라고 하고, 여러 프로세스가 함께 쓰므로 공유 메모리 링이라고 부른다. gateway가 너무 늦게 읽으면 이미 덮어쓴 체결은 놓칠 수 있다.

gateway를 여러 기계에 나눠 띄우면 같은 메모리를 함께 읽을 수 없다. 그때는 Redis의 pub/sub이나 Kafka처럼 네트워크로 메시지를 전달하는 방법이 필요하다. 저장소에는 공유 메모리 링 대신 Kafka를 쓰는 구성도 있다.[^4]

**배포와 종료 신호**도 다르게 다뤄야 한다. Kubernetes는 Pod을 내릴 때 컨테이너의 주 프로세스에 SIGTERM을 보내고, 유예 시간(기본 30초)이 지나도 남은 프로세스에는 KILL을 보낸다. 이와 병행해 컨트롤 플레인은 종료 중인 Pod을 Service의 엔드포인트에서 빼는 절차를 시작한다.[^5] 두 절차는 따로 진행되므로, 엔드포인트에서 빠졌다는 사실이 모든 로드 밸런서에 반영되기 전에는 SIGTERM을 받은 Pod에도 새 연결이 도착할 수 있다.

API 서버는 SIGTERM을 받은 뒤 처리 중인 요청을 마치고 종료할 수 있다. 웹소켓 서버는 연결이 스스로 끝나기를 기다리면 몇 시간이 걸리므로 서버가 먼저 끊어야 한다. 사용자는 그 뒤에 다른 서버로 다시 연결해야 한다. 따라서 종료 전에 클라이언트에게 연결을 끊겠다고 알리고, 다시 연결할 서버도 준비해 둬야 한다.

새로 뜬 서버가 연결을 받을 준비가 됐는지 확인하는 장치가 readiness probe(준비 상태 검사)다. Kubernetes는 이 검사를 통과하지 못한 Pod을 트래픽 대상에서 뺀다.[^6] 다만 readiness가 내려가는 Pod에 새 연결이 도착하는 구간까지 없애 주지는 않는다.

<LiveDemo src="/demos/websocket-trade-server-path-and-os-basics/index.html?view=arch" title="서버를 여러 대로 늘린 구성. 파란 선은 브라우저의 연결이 지나는 길이고, 주황 선은 체결이 지나는 길이다" height={497} />

그림에서 브라우저의 연결은 로드 밸런서를 거쳐 어느 한 기계의 gateway에 붙고, 체결은 브로커를 거쳐 모든 gateway에 전달된다. 2편부터 4편까지는 이 중 기계 하나 안에서 일어나는 일을 다뤘다. 측정에 쓴 서버도 한 기계에 feed와 gateway를 함께 띄우고 공유 메모리 링으로 체결을 전달했다.

## 프록시가 넘기지 않는 헤더

Node.js 서버 앞에 쓰던 nginx 설정을 그대로 웹소켓에 쓰면 어떻게 되는지부터 확인했다. `proxy_pass` 한 줄만 있는 설정이다.

```nginx
location /ws {
    proxy_pass http://127.0.0.1:8080;
}
```

이 프록시를 거쳐 업그레이드 요청을 보내면, gateway에 직접 보냈을 때 돌아오던 101 대신 502가 돌아온다.

```text
$ curl -s -i -N \
    -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
    -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
    -H 'Sec-WebSocket-Protocol: v12.stomp' \
    http://127.0.0.1:18080/ws
HTTP/1.1 502 Bad Gateway
Server: nginx/1.29.7
```

이유는 nginx의 오류 로그에 남는다.

```text
2026/11/22 15:13:32 [error] 33599#0: *1 upstream prematurely closed connection while reading response header from upstream, client: 127.0.0.1, server: , request: "GET /ws HTTP/1.1", upstream: "http://127.0.0.1:8080/ws", host: "127.0.0.1:18080"
```

`Upgrade`와 `Connection`은 hop-by-hop 헤더(바로 다음 구간까지만 유효한 헤더)여서, nginx는 클라이언트가 보낸 이 두 헤더를 뒤의 서버에 넘기지 않는다.[^7] gateway에는 업그레이드 헤더가 빠진 평범한 `GET /ws`가 도착했다. gateway는 웹소켓이 아닌 요청에는 응답하지 않고 연결을 닫는데(같은 요청을 gateway에 직접 보내면 curl이 빈 응답으로 끝난다), nginx는 응답 없이 닫힌 연결을 502로 바꿔 클라이언트에 돌려줬다. nginx 문서에 있는 대로 두 줄을 더하면 101이 돌아온다.

```nginx
location /ws {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

프론트엔드에서 이 실패가 어떻게 보이는지도 확인했다. 브라우저와 같은 `WebSocket` API를 쓰는 Node.js 24의 클라이언트에서는 `onerror`가 불린 뒤 닫힘 코드 1006이 왔다. 1006은 Close 프레임을 주고받지 못하고 연결이 비정상으로 끝났음을 나타내도록 명세가 예약해 둔 값이다.[^8] `WebSocket` API는 핸드셰이크 응답의 HTTP 상태 코드를 알려 주지 않으므로, 클라이언트 코드만으로는 원인이 프록시 설정이라는 것을 알 수 없고 nginx 로그를 확인해야 한다.

## 프록시의 유휴 시간 제한

두 줄을 넣은 프록시 뒤에 이번에는 핸드셰이크만 하고 아무것도 보내지 않는 웹소켓 서버를 붙였다. 같은 프록시를 거쳐 gateway에도 연결을 하나 만들고, 두 연결 모두 구독 없이 75초 동안 지켜봤다. 두 클라이언트는 `CONNECT` 프레임 하나를 보낸 뒤로는 아무것도 보내지 않았다.

```text
# 아무것도 보내지 않는 서버
+0.018s open protocol=v12.stomp
+60.017s error
+60.017s close code=1006 reason="" wasClean=false messages=0 heartbeats=0

# gateway
+0.017s open protocol=v12.stomp
+0.017s CONNECTED version:1.2 heart-beat:5000,5000
+75.013s still open after 75s messages=0 heartbeats=14
```

아무것도 보내지 않는 서버와의 연결은 60.017초에 끊겼고, nginx 로그에는 이렇게 남았다.

```text
2026/11/22 15:15:04 [info] 34530#0: *2 upstream timed out (60: Operation timed out) while proxying upgraded connection, client: 127.0.0.1, server: , request: "GET /silent HTTP/1.1", upstream: "http://127.0.0.1:19090/silent", host: "127.0.0.1:18081"
```

nginx는 뒤의 서버가 60초 동안 아무것도 보내지 않으면 연결을 닫는다. 이 시간은 `proxy_read_timeout`으로 늘릴 수 있다.[^9] gateway가 5초마다 보내는 줄바꿈 한 글자도 nginx에는 데이터이므로, heartbeat가 오면 연결은 끊기지 않는다. heartbeat는 상대가 살아 있는지 확인하는 데 쓰이지만, 프록시가 조용한 연결을 끊지 않도록 하는 역할도 한다. 체결이 드문 종목만 구독한 사용자가 60초마다 끊겼다 다시 붙는 일을 막으려면, 서버의 heartbeat 간격이 그 사이에 있는 모든 프록시와 로드 밸런서의 유휴 시간 제한보다 짧아야 한다.

## 연결 수 한도

연결 하나가 fd 하나와 그만큼의 메모리를 쓰므로, 서버에는 받을 수 있는 연결 수의 한도가 필요하다. Node.js의 `net.Server`에는 `maxConnections`가 있고, 문서에는 한도에 이르면 cluster 모드가 아닌 프로세스는 새 연결을 닫는다고 적혀 있다.[^10] gateway에도 `--max-connections`가 있는데, 넘친 연결을 다루는 방식이 다르다. 한도를 2로 두고 연결 두 개를 붙인 뒤 세 번째 업그레이드 요청을 보낸 결과다.

```text
HTTP/1.1 503 Service Unavailable
retry-after: 1
```

`maxConnections`를 2로 둔 Node.js HTTP 서버에 응답을 미루는 요청 두 개로 연결을 채운 뒤 세 번째 HTTP 요청을 보내면, 응답 없이 연결이 끊겼다(curl 종료 코드 56, 수신 실패). gateway는 업그레이드를 거절하는 HTTP 응답을 보내고, 1초 뒤에 다시 시도하라는 `retry-after` 헤더를 붙인다.[^11] 다만 브라우저에서는 이 차이가 드러나지 않는다. 같은 세 번째 연결을 `WebSocket`으로 시도하면 앞의 502 때와 똑같이 1006만 온다. 503은 프록시의 접근 로그와 지표에 거절로 남는다는 점에서 말없이 닫힌 연결보다 원인을 찾기 쉽고, 브라우저가 언제 다시 연결할지는 여전히 클라이언트 코드가 정해야 한다.

## SIGTERM을 받은 서버

Node.js 웹소켓 서버의 SIGTERM 핸들러에서 `wss.close()`와 `server.close()`를 호출해도 기존 연결은 남아 있을 수 있다. `ws` 8.23.0 문서에 따르면 `wss.close()`는 새 연결만 막고 기존 연결은 자동으로 닫지 않는다.[^12] `net.Server`의 `close()`도 새 연결을 받지 않을 뿐 기존 연결은 유지한다. 게다가 SIGTERM에 핸들러를 등록하면 프로세스가 스스로 끝나는 기본 동작이 사라진다.[^13] 이 두 호출만 넣은 서버에 클라이언트를 하나 붙이고 SIGTERM을 보낸 뒤, Kubernetes의 유예 시간 대신 8초 뒤에 KILL을 보냈다.

```text
server SIGTERM (naive)
server still alive 8s after SIGTERM, sending KILL
client close code=1006 reason="" wasClean=false ticks=10
```

서버는 SIGTERM을 받고도 살아서 1초마다 메시지를 계속 보냈고, 클라이언트는 KILL과 함께 1006으로 끊겼다. 유예 시간이 기본값 30초라면 이 상태가 30초 동안 이어진다. 핸들러에서 연결마다 직접 닫도록 바꿨더니, SIGTERM을 받은 지 3ms 만에 1001(서버가 내려간다는 뜻의 "going away")로 정상 종료됐다.

```js
process.on('SIGTERM', () => {
  for (const ws of wss.clients) ws.close(1001, 'server shutdown')
  wss.close()
  server.close(() => process.exit(0))
})
```

```text
server SIGTERM (close-clients)
server http server closed
client close code=1001 reason="server shutdown" wasClean=true ticks=1
```

gateway는 처음부터 이렇게 동작하도록 만들었다. SIGTERM을 받으면 새 연결을 막고, 연결마다 프레임을 쓰는 태스크가 STOMP의 `ERROR` 프레임으로 종료를 알린 뒤 웹소켓을 닫는다.[^14]

```rust
_ = shutdown.changed() => {
    let _ = writer.send(Message::text(stomp::error("server-shutdown"))).await;
    let _ = writer.close().await;
    return "server_shutdown";
}
```

구독 중인 클라이언트를 붙여 놓고 gateway에 SIGTERM을 보낸 결과다. 위는 gateway의 로그, 아래는 클라이언트가 받은 것이다.

```text
2026-11-22T06:18:28.885591Z  INFO ws_trade_server::gateway: event="shutdown_requested"
2026-11-22T06:18:28.885728Z  INFO ws_trade_server::gateway: event="shutdown_complete"

+3.009s ERROR message:server-shutdown
+3.010s close code=1005 reason="" wasClean=true messages=12 heartbeats=0
```

gateway가 종료 요청을 받고 끝내기까지 0.14ms가 걸렸고, 클라이언트는 같은 밀리초(06:18:28.885)에 `ERROR`를 받았다. 닫힘 코드 1005는 Close 프레임에 상태 코드가 없을 때 쓰는 값이다.[^8] gateway는 종료 사유를 웹소켓의 닫힘 코드 대신 STOMP의 `ERROR` 프레임에 담는다. 송신이 막혀 이 통지를 보내지 못하는 연결은 3초까지만 기다린 뒤 끊는다.

기본 구성의 gateway는 SIGTERM을 받자마자 새 연결을 받던 소켓을 닫는다. 엔드포인트 제외가 로드 밸런서에 반영되기 전에 도착한 연결은 접속 자체가 거절되고, 클라이언트가 다시 연결을 시도해야 한다.[^15]

그다음은 끊긴 클라이언트가 다시 붙는 문제다. 연결 1만 개가 한꺼번에 끊기면 다시 연결하려는 요청도 한꺼번에 온다. 저장소의 재접속 예제는 직전 연결이 30초 넘게 유지됐으면 시도 횟수를 0으로 되돌리고, 그렇지 않으면 시도할 때마다 대기 시간의 상한을 두 배로 늘린다(최대 30초). 실제로 기다리는 시간은 0부터 그 상한 사이에서 무작위로 고른다.[^16]

```js
attempts = Date.now() - started > 30000 ? 0 : Math.min(attempts + 1, 6)
await sleep(Math.random() * Math.min(30000, 500 * 2 ** attempts))
```

대기 시간에 무작위 값을 섞는 것(지터)은 재시도 1만 건이 같은 순간에 몰리지 않도록 하기 위해서다. 재시도를 받아 줄 gateway도 체결을 보낼 준비가 돼 있어야 한다. 저장소의 배포 설정에서는 readiness probe로 이를 확인한다. gateway는 허용한 두 topic 모두에 최근 10초 안의 체결이 있어야 준비됐다고 답한다.[^17] 프로세스가 실행되고 포트가 열렸더라도 체결을 받을 수 없다면 사용자를 연결해 줄 수 없기 때문이다.

## gateway를 늘리는 방법

같은 기계 안에서 gateway를 늘리는 것은 간단하다. 링이 파일이므로 gateway 프로세스를 하나 더 띄워 같은 파일을 읽게 하면 된다. 포트만 다르게 gateway 2개를 띄우고 각각에 같은 종목을 구독했더니, 3초 동안 받은 14건의 본문이 두 연결에서 바이트 단위로 같았고 도착한 밀리초도 14건 모두 같았다. 저장소의 Kubernetes 배포 설정은 feed와 gateway를 한 Pod에 넣고, 메모리에 만든 볼륨 하나를 함께 마운트해 그 안의 링 파일을 공유한다. gateway는 이 볼륨을 읽기 전용으로 마운트한다.[^18]

```yaml
volumes:
  - name: ring
    emptyDir: {medium: Memory, sizeLimit: 16Mi}
```

기계가 달라지면 공유 메모리로 체결을 전달할 수 없다. 같은 커널이 두 프로세스에 같은 페이지를 연결해 주는 방식이기 때문이다. 저장소의 HA 구성에서는 feed가 Kafka에 체결을 기록하고, 모든 gateway가 그 로그를 각자 읽도록 했다.[^4] 앞의 구성도에서 브로커로 Kafka를 쓴 경우다. 체결이 지나는 길에 네트워크 구간이 하나 더 생긴다. 이 구성을 AWS에 올려 잰 결과는 [6편](/2026/11/websocket-trade-server-eks-and-nlb)에서 다룬다.

## 서버 밖에서 끊기는 연결

체결 프레임은 서버 기계를 나온 뒤에도 브라우저에 닿기까지 프록시와 로드 밸런서를 거친다. 실험에 쓴 nginx에서는 헤더 두 줄을 넘기지 않아 502가 돌아왔고, 60초 동안 조용한 연결은 끊겼다. 서버가 프레임을 제대로 만드는 것만으로는 사용자가 계속 체결을 받을 수 없었다.

배포도 마찬가지다. SIGTERM을 받은 서버가 연결을 직접 닫지 않으면 클라이언트는 프로세스가 강제로 종료될 때 1006으로 끊긴다. 서버가 연결을 닫더라도, 클라이언트가 무작위 대기 시간을 섞어 다시 연결하고 그 연결을 받아 줄 gateway가 체결을 받을 준비가 돼 있어야 끊긴 시간이 짧게 끝난다. 브라우저에서는 이 실패들이 비슷하게 보이므로, 원인은 프록시의 로그와 서버의 지표에서 찾아야 한다.

[^1]: 서버와 측정 도구는 [yceffort/ws-trade-server](https://github.com/yceffort/ws-trade-server)에 있다. 이 글의 코드와 실험은 연결 한도, 종료 통지, 배포 설정이 들어간 커밋 `5270364` 기준이다. 2편부터 4편까지 인용한 커밋보다 뒤의 코드라서 gateway 코드의 모양이 앞 편과 다를 수 있다.

[^2]: [Node.js v24.22.3 문서, Cluster의 How it works](https://nodejs.org/docs/v24.22.3/api/cluster.html#how-it-works). 원문은 "the primary process listens on a port, accepts new connections and distributes them across the workers in a round-robin fashion"이고, Windows를 뺀 모든 플랫폼의 기본 방식이다.

[^3]: [Socket.IO 문서, Adapter](https://socket.io/docs/v4/adapter/). 원문은 "When scaling to multiple Socket.IO servers, you will need to replace the default in-memory adapter by another implementation, so the events are properly routed to all clients."이다. Redis를 통해 다른 서버로 이벤트를 전달하는 과정은 [Redis adapter 문서](https://socket.io/docs/v4/redis-adapter/#how-it-works)에 설명되어 있다.

[^4]: [yceffort/ws-trade-server `5270364` `docs/ha-design.md` L7](https://github.com/yceffort/ws-trade-server/blob/527036486bb8fe2a5654916d133bfd2ab0587aef/docs/ha-design.md?plain=1#L7). 기본 구성은 여전히 공유 메모리 링이고, Kafka 구성은 별도 입력 어댑터와 배포 설정으로 켠다.

[^5]: [Kubernetes 문서, Pod Termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/). 원문은 "kubelet makes requests to the container runtime to attempt to stop the containers in the pod by first sending a TERM (aka. SIGTERM) signal, with a grace period timeout, to the main process in each container", "Once the grace period has expired, the KILL signal is sent to any remaining processes", "The default `terminationGracePeriodSeconds` setting is 30 seconds."이다. 종료 중인 Pod의 엔드포인트는 `ready`가 `false`여서 "load balancers will not use it for regular traffic"이라고 적혀 있다.

[^6]: [Kubernetes 문서, Pod Lifecycle의 Readiness probe](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#readiness-probe). 원문은 "Readiness probes determine when a container is ready to accept traffic."이고, 검사가 실패하면 그 Pod의 IP를 Service의 EndpointSlice에서 뺀다.

[^7]: [nginx 문서, WebSocket proxying](https://nginx.org/en/docs/http/websocket.html). 원문은 "hop-by-hop headers including “Upgrade” and “Connection” are not passed from a client to proxied server"이다. 문서의 예시 설정에는 1.29.7보다 오래된 nginx에서 `proxy_http_version 1.1;`도 필요하다는 주석이 있다.

[^8]: [RFC 6455, 7.4.1. Defined Status Codes](https://www.rfc-editor.org/rfc/rfc6455#section-7.4.1). 1006은 "the connection was closed abnormally, e.g., without sending or receiving a Close control frame", 1005는 "no status code was actually present"를 나타내도록 예약된 값이고, 둘 다 Close 프레임에 직접 적어 보낼 수 없다.

[^9]: [nginx 문서, WebSocket proxying](https://nginx.org/en/docs/http/websocket.html). 원문은 "By default, the connection will be closed if the proxied server does not transmit any data within 60 seconds. This timeout can be increased with the proxy_read_timeout directive."이다.

[^10]: [Node.js v24.22.3 문서, net의 server.maxConnections](https://nodejs.org/docs/v24.22.3/api/net.html#servermaxconnections). 원문은 "If the process is not running in cluster mode, Node.js will close the connection."이다.

[^11]: 503 응답은 [yceffort/ws-trade-server `5270364` `src/connection.rs` L36-L40](https://github.com/yceffort/ws-trade-server/blob/527036486bb8fe2a5654916d133bfd2ab0587aef/src/connection.rs#L36-L40)에서 만든다.

[^12]: [ws 8.23.0 `doc/ws.md`의 server.close([callback])](https://github.com/websockets/ws/blob/8.23.0/doc/ws.md?plain=1#L259-L268). 원문은 "Prevent the server from accepting new connections and close the HTTP server if created internally. … Existing connections are not closed automatically."이다.

[^13]: [Node.js v24.22.3 문서, net의 server.close()](https://nodejs.org/docs/v24.22.3/api/net.html#serverclosecallback)는 "Stops the server from accepting new connections and keeps existing connections."이고, [같은 버전의 process 문서, Signal events](https://nodejs.org/docs/v24.22.3/api/process.html#signal-events)의 SIGTERM과 SIGINT 항목에는 "If one of these signals has a listener installed, its default behavior will be removed."라고 적혀 있다.

[^14]: [yceffort/ws-trade-server `5270364` `src/connection/write.rs` L39-L43](https://github.com/yceffort/ws-trade-server/blob/527036486bb8fe2a5654916d133bfd2ab0587aef/src/connection/write.rs#L39-L43)

[^15]: 기다리는 시간은 [`src/lib.rs` L77](https://github.com/yceffort/ws-trade-server/blob/527036486bb8fe2a5654916d133bfd2ab0587aef/src/lib.rs#L77)의 `shutdown_timeout`이고, 시간이 지나면 [`src/server.rs` L209-L212](https://github.com/yceffort/ws-trade-server/blob/527036486bb8fe2a5654916d133bfd2ab0587aef/src/server.rs#L209-L212)에서 남은 연결을 취소한다. 기본 구성에서 종료 신호를 받으면 accept 루프를 바로 빠져나오고([`src/server.rs` L147-L150](https://github.com/yceffort/ws-trade-server/blob/527036486bb8fe2a5654916d133bfd2ab0587aef/src/server.rs#L147-L150)), 새 연결을 받던 소켓은 [L199](https://github.com/yceffort/ws-trade-server/blob/527036486bb8fe2a5654916d133bfd2ab0587aef/src/server.rs#L199)에서 닫는다. HA 구성은 이 대신 별도의 drain 절차를 따른다. 모두 커밋 `5270364` 기준이다.

[^16]: [yceffort/ws-trade-server `5270364` `examples/reconnect.mjs` L39-L40](https://github.com/yceffort/ws-trade-server/blob/527036486bb8fe2a5654916d133bfd2ab0587aef/examples/reconnect.mjs#L39-L40)

[^17]: [yceffort/ws-trade-server `5270364` `deploy/README.md` L22](https://github.com/yceffort/ws-trade-server/blob/527036486bb8fe2a5654916d133bfd2ab0587aef/deploy/README.md?plain=1#L22). 같은 문서에 이 검사는 항상 데이터를 만드는 합성 feed용 정책이고, 휴장이나 거래가 드문 실제 종목에 쓸 정책은 아니라고 적혀 있다.

[^18]: [yceffort/ws-trade-server `5270364` `deploy/k8s/deployment.yaml` L132-L134](https://github.com/yceffort/ws-trade-server/blob/527036486bb8fe2a5654916d133bfd2ab0587aef/deploy/k8s/deployment.yaml#L132-L134). feed는 L73에서 이 볼륨을 쓰기 가능하게, gateway는 L113에서 `readOnly: true`로 마운트한다.
