---
title: 'EKS와 NLB 뒤에서 <em>웹소켓 연결</em>은 언제 끊기는가'
tags:
  - networking
  - backend
  - kubernetes
published: false
date: 2026-11-20 14:00:00
series: '증권 체결 웹소켓 서버 만들기'
seriesOrder: 6
description: '직접 만든 체결 웹소켓 서버를 AWS EKS와 내부 NLB에 올려 연결 1,000개로 배포, AZ 차단, 인스턴스 종료를 잰 기록. readiness gate가 없을 때 생긴 16초 공백, broker 한 대가 응답 없이 사라지자 모든 AZ의 연결이 끊긴 원인과 고친 방법, 재지 않은 범위를 정리한다'
---

> 이 시리즈의 서버는 학습용으로 직접 만든 것이다. 어떤 회사의 비공개 소스 코드도 참고하지 않았고, 내가 다니는 회사의 코드나 시스템과도 관련이 없다. 근거로 삼은 것은 브라우저에서 관찰할 수 있는 공개 프레임과 공개 문서, 오픈 소스뿐이다.

AWS의 가용 영역(AZ, 같은 리전 안에서 전원과 네트워크를 따로 쓰는 데이터센터 묶음) 하나를 두 가지 방법으로 없애 봤다. 처음에는 AZ b의 서브넷 3개에 모든 패킷을 버리는 네트워크 ACL을 붙였고, 다음에는 AZ b의 서버 인스턴스를 종료했다. 클라이언트 1,000개 중 AZ b의 gateway에 붙어 있던 것은 3분의 1 남짓이었다. 인스턴스를 종료했을 때는 그 gateway의 연결 337\~345개만 끊겼다. 서브넷을 막았을 때는 1,000개가 모두 끊겼고, 장애가 없는 AZ a와 c에 붙어 있던 647개는 gateway가 직접 닫았다.

[5편](/2026/11/websocket-trade-server-proxy-and-deploy)에서는 기계 한 대 앞에 nginx를 두고 프록시와 배포가 웹소켓 연결에 하는 일을 확인했다. 이번에는 같은 서버를 AWS의 EKS(Elastic Kubernetes Service, AWS가 관리하는 Kubernetes)와 NLB(Network Load Balancer, TCP 단계에서 연결을 나눠 주는 AWS의 로드 밸런서)에 올리고, 연결 1,000개를 붙인 채 배포와 장애를 일으킨 결과를 정리한다. 증권사가 실제로 이렇게 구성한다는 뜻은 아니다. 거래소 시세를 어디서 받는지, 금융회사의 클라우드 이용에 어떤 규제가 있는지는 이 실험에서 다루지 않았다. 여기서 확인한 동작은 증권과 관계없이 로드 밸런서 뒤에서 오래 유지되는 연결을 다루는 서버라면 비슷하게 겪을 일이라고 생각한다. 측정은 2026년 11월 22일 서울 리전에서 했고, 측정 환경은 끝난 뒤 지웠다.[^1]

## Table of Contents

## 측정한 구성

3편의 서버는 `feed`와 `gateway`가 한 기계의 공유 메모리 링으로 체결을 주고받는다. 기계가 여러 대가 되면 이 방법을 쓸 수 없으므로, 저장소의 HA(고가용성) 구성에서는 세 가지를 바꿨다.[^2]

- `feed`는 체결을 Kafka에 쓴다. 체결 로그는 broker 3대 모두에 복제하고, 그중 최소 2대가 받아야 쓰기가 끝난다. `gateway`는 모두 같은 로그를 각자 읽는다.
- `feed`는 활성과 대기 2개를 띄우고, Kubernetes의 Lease(여러 후보 중 하나에게만 일을 맡기는 잠금 객체)로 활성 하나를 정한다. Lease 기간은 10초다.
- 클라이언트는 다시 연결할 때 마지막으로 받은 위치(cursor)를 보내고, `gateway`는 그 뒤의 체결을 Kafka에서 읽어 다시 보내 준다. 연결마다 1초 간격으로 heartbeat가 오간다.

TLS는 5편에서 소개한 Node.js 프록시(edge)가 `gateway`와 같은 Pod 안에서 푼다. AWS에는 서울 리전 AZ 3개에 EKS 1.35 클러스터를 만들고, AZ마다 4 vCPU Graviton spot 노드(남는 용량을 싸게 빌리는 대신 AWS가 회수할 수 있는 인스턴스) 2대를 두었다. `gateway` 3개와 broker 3대는 AZ마다 하나씩, `feed` 2개는 서로 다른 노드에 배치했다. 로컬의 kind(Docker 컨테이너로 띄우는 Kubernetes)에서는 서버와 부하 발생기가 같은 CPU를 나눠 썼으므로, 이번에는 부하 발생기를 AZ a에 둔 8 vCPU on-demand 노드에서 따로 돌렸다.[^3]

클라이언트는 내부용 NLB를 거쳐 들어온다. NLB는 TCP 443을 그대로 넘기고, target으로는 Pod의 IP를 등록했다. 다른 AZ의 target에도 연결을 나눠 주는 cross-zone 부하 분산은 NLB의 기본값대로 꺼 두었다.[^4] 클라이언트가 NLB의 AZ a 노드로 들어가면 AZ a의 `gateway`에만 붙는다.

<LiveDemo src="/demos/websocket-trade-server-eks-and-nlb/index.html?view=arch" title="AWS 측정 구성. 파란 선은 클라이언트의 연결이고, 주황은 체결을 쓰는 feed다" height={527} />

## NLB가 nginx와 다른 점

5편의 nginx는 HTTP를 이해하는 프록시라서, 웹소켓으로 전환하자는 헤더를 넘기도록 설정해야 했고 60초 동안 조용한 연결을 끊었다. NLB는 TCP 연결을 target에 그대로 넘기므로 HTTP 헤더를 보지 않는다. TLS도 NLB에서 풀지 않고 Pod 안의 edge가 푼다. 그래서 5편의 502 같은 문제는 생기지 않았다.

유휴 시간 제한은 NLB에도 있다. TCP 흐름의 기본값은 350초이고, 이 시간이 지나면 NLB가 연결을 더는 추적하지 않아 그 뒤에 보낸 데이터에는 RST가 돌아온다.[^5] 이 실험에서는 모든 연결에 1초 간격으로 heartbeat가 흘러 350초에 닿은 연결이 없었다. heartbeat가 없는 조용한 연결이 실제로 350초에 끊기는지는 재지 않았다.

kind에서 쓰던 설정을 그대로 가져가면 맞지 않는 것도 있었다. annotation 없이 `type: LoadBalancer` Service를 만들면 IP target NLB가 만들어지지 않는다. NLB의 종류, target 종류, 내부용 여부는 Service를 만들 때 annotation으로 정해야 한다.[^6] NLB의 health check도 흔적을 남겼다. edge가 10초마다 세는 `tls_aborted`(TLS 단계에서 끊긴 접속)가 Pod마다 9건이었는데, kind에서 kubelet의 probe가 만들던 6건에 NLB의 health check가 더해진 값이다.

## 연결을 1,000개까지 늘렸을 때

연결을 100, 250, 500, 1,000개로 늘리며 각각 3번씩 붙였다. 12번 모두 60초 안에 모든 클라이언트가 밀린 체결을 따라잡았고, 끊긴 연결과 빠진 체결은 없었다.

먼저 한계에 닿은 것은 부하 발생기였다. 부하 컨테이너의 CPU는 클라이언트 하나당 약 4mCPU(1,000분의 4 코어)씩 늘어, 1,000개에서는 한도인 4코어에 닿았다. 이때 CPU 제한으로 멈춘 횟수가 256\~292회였고, 부하 발생기의 이벤트 루프 지연 p99는 213\~220ms였다. 같은 실행에서 서버 노드의 CPU는 최대 49%였고, 컨테이너별로는 `gateway` 0.64\~1.02코어, edge 0.72\~0.84코어, broker 0.62\~0.83코어였다.[^7] kind에서는 CPU 10개를 서버와 부하 발생기가 함께 쓰다가 1,000개에서 실패했는데, 자원을 나눈 AWS에서는 실패하지 않았다. kind의 실패를 자원을 줄여 다시 만들어 보지는 않았으므로, 원인이 자원 경쟁이었다고 확인한 것은 아니다.

## 배포할 때 target이 바뀌는 순서

연결 1,000개를 붙인 채 `gateway` 3개를 AZ 하나씩 새 버전으로 바꾸고, 다시 원래 버전으로 되돌렸다. 교체와 함께 활성 `feed`도 한 번 바꿨다. 929초 동안 체결 90,700건이 빠짐없이 한 번씩 적용됐고, 계획한 교체에서 클라이언트가 다시 연결하는 데 걸린 시간의 p99는 1.73초였다.

NLB는 target마다 상태를 둔다. 등록 중이거나 처음 health check를 하는 동안은 `initial`, 정상이면 `healthy`, 등록을 해제하며 연결을 정리하는 동안은 `draining`이다.[^8] 2초 간격으로 기록한 target 상태를 보면, readiness gate가 없을 때 교체 6번 모두 그 AZ에 `healthy` target이 하나도 없는 16초가 있었다. 새 Pod는 readiness probe를 통과하면 Kubernetes에서 Ready가 되지만, NLB가 새 target을 health check로 확인해 `healthy`로 바꾸기까지는 30초쯤 걸렸다. 새 Pod가 Ready가 된 뒤 옛 Pod를 내리자, 새 target이 아직 `initial`인 동안 옛 target이 `draining`으로 넘어갔다.

AWS Load Balancer Controller는 이 문제를 위해 pod readiness gate를 제공한다. namespace에 label을 붙이면 Controller가 Pod에 조건을 하나 더 넣고, target group의 해당 target이 `healthy`가 된 뒤에만 그 조건을 참으로 바꾼다.[^9] gate를 켜자 공백이 없어졌다. 대신 교체마다 약 30초가 더 걸려, 3개를 바꾸는 데 3분 48초 걸리던 것이 5분 36초, 되돌리는 데 4분 12초 걸리던 것이 6분 1초가 됐다. 재연결 p99는 1.85초였다.

<LiveDemo src="/demos/websocket-trade-server-eks-and-nlb/index.html?view=gate" title="gateway 하나를 교체할 때 AZ a의 옛 target과 새 target의 상태. 새 target을 등록한 시점부터 잰 값이다" height={466} />

gate가 없을 때 생긴 16초 공백 동안에도 재연결 p99는 1.5초 안팎이었다. 다른 실험에서 클라이언트가 `initial` 상태의 target에 다시 붙은 기록이 있어서, `healthy` target이 없는 동안에도 연결이 완전히 막히지는 않은 것으로 보인다. 다만 NLB가 그때 어떤 기준으로 target을 골랐는지는 확인하지 않았다.

### feed가 바뀌는 동안 target 3개가 함께 내려간 일

위의 배포에서 활성 `feed`를 바꾸는 데는 10.7초가 걸렸고, 그동안 `gateway` 3개가 모두 준비 상태를 잃었다. 클라이언트 100개로 Pod 장애를 따로 일으킨 실험에서도 `feed`를 바꾸자 세 target이 모두 등록 해제됐다가 약 9초 뒤에 다시 등록됐고, `healthy`가 되기까지 30초쯤 걸렸다. 이 실험에서 클라이언트가 다시 연결하는 데 걸린 시간의 p99는 35.0초였다.[^10] 장애가 난 것은 `feed` 하나인데 모든 AZ의 target이 내려간 이유는 `gateway`의 준비 상태 조건에 있다.

```rust
pub fn ready(&self, policy_fresh: bool) -> bool {
    let now = now_ms();
    !self.failed
        && self.caught_up
        && policy_fresh
        && self.broker_seen.is_some_and(|seen| seen.elapsed() < FRESHNESS)
        && self.log_seen.is_some_and(|seen| seen.elapsed() < FRESHNESS)
        && self.source_seen.elapsed() < FRESHNESS
        && self.snapshot.status.as_ref().is_some_and(|status| {
            status.connected
                && status.at_ms.0 <= now.saturating_add(1000)
                && now.saturating_sub(status.at_ms.0) < FRESHNESS.as_millis() as u64
        })
}
```

`FRESHNESS`는 3초다.[^11] `gateway`는 broker의 응답, 로그, 체결 원본의 상태가 모두 3초 안에 갱신돼야 준비됐다고 본다. 오래된 체결을 최신인 것처럼 내보내지 않으려는 조건이다. `feed`가 바뀌는 동안에는 새 체결과 원본 상태가 3초 넘게 오지 않으므로, 모든 `gateway`가 같은 순간에 준비 상태를 잃는다. 다음 실험에서는 이 조건 때문에 장애가 없는 AZ의 연결까지 끊겼다.

## AZ 하나를 잃었을 때

첫머리의 두 실험은 같은 AZ b를 없앴지만 결과가 달랐다.

<LiveDemo src="/demos/websocket-trade-server-eks-and-nlb/index.html?view=az" title="같은 AZ b를 서브넷 차단과 인스턴스 종료로 없앴을 때 끊긴 연결의 범위" height={341} />

### 응답 없이 사라진 broker

서브넷 차단은 AZ b의 서브넷 3개를 규칙이 하나도 없는 네트워크 ACL로 180초 동안 바꾸는 방식으로 했다. 네트워크 ACL은 연결 상태를 기억하지 않으므로 이미 맺은 연결의 패킷도 버려진다. AZ b의 broker는 프로세스가 살아 있지만, 보내는 응답이 다른 broker와 클라이언트에게 닿지 않는다.

체결 88,608건은 빠짐없이 한 번씩 적용됐고, 차단을 푼 뒤 모든 클라이언트가 돌아왔다. 하지만 끊긴 이유를 세어 보면 `receive-deadline` 353건과 `source-stale` 647건이었다. 앞의 것은 AZ b의 경로에 있던 연결이 3초 동안 아무것도 받지 못해 클라이언트가 끊은 것이고, 뒤의 것은 AZ b와 관계없는 AZ a와 c의 `gateway`가 직접 닫은 것이다. 차단 17초 뒤 AZ a와 c의 target이 등록 해제됐다가 33초에 다시 등록됐다. AZ a에 있던 활성 `feed`는 `ha-deadline`으로 재시작해 30초 뒤에 다시 활성이 됐고, 그사이 다시 연결하려던 클라이언트는 503을 5,834번 받았다.[^12]

원인은 저장소에서 로컬 Docker Compose로 재현해 찾았다. broker 3대가 controller를 겸하는 같은 설정에서 broker 하나를 `docker network disconnect`로 끊고, 끊은 시점부터 시간을 쟀다.[^13]

| 끊은 broker의 역할                               | gateway 준비 해제 | feed                                                    | gateway 회복 |
| ------------------------------------------------ | ----------------- | ------------------------------------------------------- | ------------ |
| follower만                                       | 2.96초            | 유지                                                    | 8.46초       |
| 체결과 checkpoint의 leader                       | 3.0초             | 유지                                                    | 8.4초        |
| 체결과 checkpoint의 leader, controller           | 2.81초            | 11.05초에 `ha-deadline`, 대기 feed가 23.15초에 넘겨받음 | 23.31초      |
| 모든 leader, transaction coordinator, controller | 2.9초             | 10.17초에 `ha-deadline`, 대기 feed가 넘겨받음           | 21.42초      |
| 위와 같은 leader를 정상 종료(`docker stop`)      | 해제 없음         | 유지                                                    | 해당 없음    |

예고 없이 끊은 네 경우 모두 `gateway`가 3초 안에 준비 상태를 내리고 기존 연결을 전부 닫았다. 끊은 broker가 아무 역할도 없는 follower여도 마찬가지였다. 저장소에 정리한 원인을 이 글의 흐름에 맞춰 옮기면 다음과 같다.

- Kafka의 `acks=all` 쓰기는 ISR(leader와 복제를 따라잡고 있는 replica의 목록) 전체가 복제를 마칠 때까지 기다린다. 응답 없이 사라진 broker는 controller가 heartbeat 만료(`broker.session.timeout.ms`, 기본 9초)로 격리할 때까지 ISR에 남는다. broker 3대에 복제본 3개이므로 그 broker가 leader가 아니어도 모든 commit이 8초 넘게 멈춘다.
- `gateway`의 3초 기준이 Kafka가 broker를 격리하는 시간보다 먼저 지나간다.
- controller까지 잃으면 새 controller를 뽑는 만큼 격리가 늦어져 `feed`의 10초 기한을 넘긴다. 그러면 `feed`가 재시작하고, 10초짜리 Lease가 끝나야 대기 `feed`가 넘겨받으므로 멈춤이 21\~23초로 늘어난다.
- 격리된 broker가 메타데이터에서 빠질 때 `gateway`가 받는 `DestroyBroker` 오류를 일시적인 오류로 분류하지 않아, 복제본 읽기를 실패로 처리하고 구독자를 끊었다.
- 정상 종료는 Kafka의 controlled shutdown(내려가기 전에 leader와 ISR을 다른 broker로 넘기는 절차)을 거치므로 commit이 멈추지 않는다.

AWS에서 AZ b의 broker가 어떤 역할이었는지는 기록하지 않았다. 다만 로컬에서는 follower만 끊어도 같은 일이 생겼으므로, broker가 있는 AZ를 응답 없이 잃으면 역할과 관계없이 모든 AZ의 연결이 끊긴다고 볼 수 있다. AWS에서 `feed`가 재시작했다는 것은 그때 멈춤이 10초를 넘었다는 뜻이다.

연결을 닫은 코드는 단순했다. 연결마다 250ms 간격으로 준비 상태를 확인하고, 준비되지 않았으면 바로 `source-stale`로 끝냈다.[^14] lifecycle에도 준비 상태를 잃으면 모든 연결을 닫는 경로가 하나 더 있었다.

```rust
async fn monitor(hub: &Hub) -> &'static str {
    loop {
        tokio::time::sleep(Duration::from_millis(250)).await;
        if !hub.replica_ready() {
            return "source-stale";
        }
    }
}
```

준비 상태를 내리는 기준과 기존 연결을 닫는 기준이 같은 3초였던 것이 문제였다. 준비 상태를 내리면 새 연결을 받지 않고 NLB에서도 빠지는데, 이것은 의도한 동작이다. 하지만 이미 붙어 있는 클라이언트는 체결이 몇 초 늦게 오더라도 연결을 유지하는 편이 다시 연결하는 것보다 낫다고 봤다.

### 종료를 알리고 사라진 AZ

인스턴스 종료는 AZ b의 노드 그룹을 0대로 줄여 240초 동안 두는 방식으로 두 번 했다. 첫 번째는 최종 보고서를 수집하지 못했고, 두 번째 실행에서 체결 91,651건이 빠짐없이 한 번씩 적용됐다.

EC2 인스턴스를 종료하면 OS의 종료 절차를 거친다. AZ b의 `gateway`는 종료 신호를 받아 스스로 연결을 정리했고, broker도 정상 종료해 leader와 ISR을 넘겼다. 그래서 commit은 멈추지 않았고, 끊긴 연결은 AZ b의 `gateway`에 붙어 있던 337\~345개뿐이었다. 종료 21\~22초 뒤부터 이 클라이언트들이 빠지기 시작해, 모두 다른 AZ로 다시 붙기까지 두 번 재서 77초와 106초가 걸렸다. 다시 붙는 과정이 왜 1분 넘게 걸렸는지는 따로 가리지 않았다.

다시 붙은 뒤에는 남은 `gateway` 2개가 연결을 500개씩 받았다. 이때 edge가 0.96\~1.0코어를 써서 단일 스레드의 한계에 있었다. edge만 따로 포화시켜 보니, Apple M1에서 edge 프로세스 하나는 약 750 연결(초당 약 73,000건 전달)에서 코어 하나를 다 썼고, 그 뒤로는 이미 붙은 연결은 유지하지만 새 TLS 접속을 `ECONNRESET`으로 끊었다. TLS 협상도 같은 스레드가 처리하므로, 다시 연결하려는 클라이언트가 몰리면 이 한계를 먼저 넘는다. 그래서 edge도 Node.js의 `cluster` 모듈로 worker를 여러 개 띄우게 바꿨고, worker 2개로는 1,800 연결까지 접속 실패가 없었다.[^15] 바꾼 구성으로 AWS에서 `gateway` 하나를 잃는 상황을 다시 재지는 않았다.

### 고친 것

저장소에서는 네 가지를 바꿨다.[^16]

- `gateway`는 지금처럼 3초 기준으로 준비 상태를 내려 새 연결을 거절한다. 하지만 기존 연결에는 `source-stale`을 한 번 알리고, 멈춤이 30초를 넘을 때만 닫는다. 30초는 고치기 전에 잰 가장 긴 멈춤 23.31초를 덮으면서, 클라이언트가 데이터 없이 기다리는 시간의 상한이다. 복제본 읽기가 실패했을 때는 기다리지 않고 닫는다.
- `DestroyBroker`를 일시적인 오류로 보고, 읽던 위치를 유지한다.
- `feed`의 기한을 30초로 늘리고, 요청 하나의 socket timeout은 10초로 제한했다. librdkafka(Rust 클라이언트가 쓰는 C 라이브러리)는 쓰기 요청에 socket timeout과 남은 메시지 기한 중 작은 값을 쓰므로, 기한만 30초로 늘리면 죽은 leader로 나간 요청이 다른 broker로 다시 보내지지 않고 30초를 다 기다렸다. 가장 나쁜 배치에서 9번 중 2번 이렇게 `feed`가 멈췄다.
- Kafka가 broker를 격리하는 시간을 3초 아래로 줄이는 방법은 택하지 않았다. GC나 CPU 부족만으로 멀쩡한 broker가 격리될 수 있기 때문이다.

고친 감시 코드는 멈춘 시각을 기억해 두고, 실패했거나 30초가 지났을 때만 끝낸다.[^17]

```rust
async fn monitor(health: impl Fn() -> (bool, bool), grace: Duration) -> &'static str {
    let mut stale = None;
    loop {
        tokio::time::sleep(Duration::from_millis(250)).await;
        let (ready, failed) = health();
        if failed {
            return "source-stale";
        }
        if ready {
            stale = None;
        } else if stale.get_or_insert_with(Instant::now).elapsed() >= grace {
            return "source-stale";
        }
    }
}
```

<LiveDemo src="/demos/websocket-trade-server-eks-and-nlb/index.html?view=fix" title="체결이 멈췄을 때 기존 연결이 닫히는 시점. 고치기 전과 고친 뒤" height={354} />

고친 뒤에는 로컬에서 `gateway` 2개에 클라이언트 20개를 붙이고 체결 파티션의 leader를 25초 동안 끊어 확인했다. 모든 leader와 transaction coordinator, controller를 broker 하나에 모은 가장 나쁜 배치에서 10번 모두 끊긴 연결이 없었고, 적용된 체결이 기록과 일치했다. socket timeout을 제한하기 전에는 같은 배치에서 9번 중 2번 실패했다. 실패율이 그대로여도 10번 연속 통과할 확률이 약 8%이므로, 이 결과만으로 고쳐졌다고 단정하지 않고 원인 설명과 함께 판단했다.

AWS에서는 다시 재지 않았다. 준비 상태를 내린 `gateway`는 NLB에서 등록 해제된다. AWS 문서에는 등록 해제된 target으로 트래픽을 보내지 않고, 처리 중인 요청이 끝날 때까지 `draining` 상태로 둔다고 적혀 있다.[^18] 몇 시간씩 이어지는 웹소켓 연결이 이때 NLB를 거쳐 그대로 유지되는지는 문서만으로 판단하기 어렵다. 실제 AZ 차단에서 멈춤이 30초 안에 끝나는지도 AWS에서 다시 재 봐야 안다. AWS에서 broker Pod 하나를 삭제했을 때도 `gateway` 전체가 약 21초 동안 준비 상태를 잃었는데, 로컬의 정상 종료로는 재현되지 않았고 원인도 확인하지 않았다.

## kind에서는 보이지 않던 것

로컬에서 통과한 구성을 AWS에 올리자 다음 문제가 드러났다.[^19]

- EBS의 ext4 볼륨은 최상위에 `lost+found` 디렉터리가 있는데, Kafka는 로그 디렉터리에 그런 항목이 있으면 시작하지 않았다. StorageClass의 파일 시스템을 xfs로 바꿔 해결했다.
- VPC CNI에서 NetworkPolicy(Pod 사이의 통신 허용 목록)를 집행하게 하자 막아야 하는 경로 8개는 모두 막혔다. 그런데 이름 붙은 targetPort를 쓰는 `gateway` Service의 ClusterIP가 허용 목록에 들어가지 않아, 클러스터 안에서 Service 주소로 붙는 클라이언트 30개가 모두 접속에 실패했다. NLB를 거치는 경로는 영향이 없었다.
- 돌아가는 클러스터에서 NetworkPolicy 집행을 켜는 순간 활성 `feed`가 broker 연결을 약 9초 잃고 `ha-deadline`으로 재시작했다.
- spot 노드는 측정 중에 세 번 교체됐다. CoreDNS 2개가 모두 한 AZ에 있어서, AZ 장애는 CoreDNS가 없는 AZ에 넣었다.

## 비용

시간으로 붙는 요금은 시간당 약 0.6달러였고 부하 노드를 켜면 약 0.93달러였다. spot 노드 6대, EKS 제어 영역 0.10달러, NLB 0.0225달러, on-demand c7g.2xlarge 0.3264달러를 더한 값이다. 트래픽으로 붙는 요금이 이보다 컸다. 클라이언트 1,000개는 NLB를 거쳐 초당 약 57MB를 받았고, 측정 전체에서 NLB가 288GB를 처리했다. 여기에 NLB의 처리 용량 요금(GB당 0.006달러)과 AZ 사이 전송 요금(방향마다 GB당 0.01달러)이 붙는다. 부하 발생기가 AZ a에 있고 cross-zone이 꺼져 있어 트래픽의 3분의 2가 AZ를 넘었다. 클라이언트 1,000개를 15분 동안 돌리는 한 번에 트래픽 요금만 약 1달러였다.[^20] 실제 서비스라면 클라이언트가 인터넷에 있으므로 요금 구조가 다르고, 그 경우는 재지 않았다.

## 재지 않은 것

이 측정은 내부용 NLB 하나와 spot 노드에서 한 번씩 한 것이다. 인터넷에 공개한 로드 밸런서, EBS까지 포함한 AZ 전체 장애, 서로 다른 버전이 섞인 상태, on-demand 노드에서의 반복 측정, heartbeat 없는 연결의 350초 제한, 운영 수준의 SLO는 재지 않았다. 고친 코드도 로컬에서만 확인했다.

그래도 한 가지는 분명하게 남았다고 생각한다. 끊김의 범위를 정한 것은 AZ가 아니라 두 타이머의 차이였다. Kafka가 응답 없는 broker를 격리하는 데 9초 안팎이 걸리는데, `gateway`는 3초 만에 연결을 닫았다. 인스턴스 종료처럼 끝을 알리는 장애에서는 이 차이가 드러나지 않았다. 장애를 일으켜 볼 때 종료를 알리는 방식만 쓰면, 응답 없이 사라지는 장애에서 연결이 어디까지 끊기는지는 알 수 없을 가능성이 높다.

[^1]: 서버와 측정 도구, 결과는 [yceffort/ws-trade-server](https://github.com/yceffort/ws-trade-server)에 있다. AWS 측정에 쓴 이미지는 로컬 병합 커밋 `cb5a34c`로 만들었고(결과 파일의 `environment.code_commit`), 이 커밋의 `src`와 `edge`는 저장소의 `9165499`와 같다. 고치기 전 코드는 `9165499`, 고친 뒤 코드와 문서는 `4ac2522` 기준으로 인용한다. 측정 결과의 표는 [`4ac2522` `docs/ha-capacity.md` L57-L79](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/docs/ha-capacity.md?plain=1#L57-L79)에 있다.

[^2]: 구성의 결정은 [`4ac2522` `docs/ha-design.md` L33-L62](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/docs/ha-design.md?plain=1#L33-L62)에 있다. 체결 토픽의 복제본 수와 최소 ISR은 [`9165499` `deploy/ha/bootstrap.sh` L8](https://github.com/yceffort/ws-trade-server/blob/916549983c3f0dd6ba1d7a2a71df2a9e5a983ad1/deploy/ha/bootstrap.sh#L8)의 `--replication-factor 3 --config min.insync.replicas=2`다.

[^3]: 클러스터 구성은 [`4ac2522` `deploy/aws/README.md` L5-L11](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/deploy/aws/README.md?plain=1#L5-L11)에, 노드와 버전은 [`9165499` `bench/results/ha/aws-environment.txt`](https://github.com/yceffort/ws-trade-server/blob/916549983c3f0dd6ba1d7a2a71df2a9e5a983ad1/bench/results/ha/aws-environment.txt)에 있다.

[^4]: [AWS 문서, Network Load Balancer의 Cross-zone load balancing](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#cross-zone-load-balancing). 원문은 "By default, each Network Load Balancer node distributes traffic across the registered targets in its Availability Zone only."이다.

[^5]: [AWS 문서, Network Load Balancer의 Connection idle timeout](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#connection-idle-timeout). 원문은 "The default idle timeout value for TCP flows is 350 seconds, but can be updated to any value between 60-6000 seconds."이고, 시간이 지나면 "the connection is no longer tracked"라고 적혀 있다.

[^6]: 사용한 annotation은 [`4ac2522` `deploy/aws/README.md` L19](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/deploy/aws/README.md?plain=1#L19)의 `aws-load-balancer-type: external`, `aws-load-balancer-nlb-target-type: ip`, `aws-load-balancer-scheme: internal`, `aws-load-balancer-subnets`다. kind와 달랐던 점은 같은 파일 L33에 있다.

[^7]: [`4ac2522` `docs/ha-capacity.md` L73](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/docs/ha-capacity.md?plain=1#L73). 실행별 값은 `bench/results/ha/aws-stair.json`에 있다.

[^8]: [AWS 문서, Target health status](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/target-group-health-checks.html#target-health-states). 원문은 `initial`이 "The load balancer is in the process of registering the target or performing the initial health checks on the target.", `draining`이 "The target is deregistering and connection draining is in process."이다.

[^9]: [AWS Load Balancer Controller 문서, Pod readiness gate](https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/deploy/pod_readiness_gate/#pod-readiness-gate). 원문은 "the target group might only have registered targets that are in »Initial« or »Draining« state"라는 상황을 설명하고, 조건을 "only when the corresponding target in the ALB/NLB target group shows a health state of »Healthy«" 참으로 바꾼다고 적고 있다. 저장소에서는 [`4ac2522` `deploy/aws/README.md` L20](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/deploy/aws/README.md?plain=1#L20)처럼 namespace에 `elbv2.k8s.aws/pod-readiness-gate-inject=enabled`를 붙였다.

[^10]: [`4ac2522` `docs/ha-capacity.md` L75-L77](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/docs/ha-capacity.md?plain=1#L75-L77). target 상태의 시각은 [`9165499` `bench/results/ha/aws-timelines.txt`](https://github.com/yceffort/ws-trade-server/blob/916549983c3f0dd6ba1d7a2a71df2a9e5a983ad1/bench/results/ha/aws-timelines.txt)에 있다.

[^11]: [yceffort/ws-trade-server `9165499` `src/ha/replica.rs` L47-L60](https://github.com/yceffort/ws-trade-server/blob/916549983c3f0dd6ba1d7a2a71df2a9e5a983ad1/src/ha/replica.rs#L47-L60). `FRESHNESS`는 같은 파일 [L13](https://github.com/yceffort/ws-trade-server/blob/916549983c3f0dd6ba1d7a2a71df2a9e5a983ad1/src/ha/replica.rs#L13)에 있다.

[^12]: [`4ac2522` `docs/ha-capacity.md` L79](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/docs/ha-capacity.md?plain=1#L79), [이슈 #94](https://github.com/yceffort/ws-trade-server/issues/94). 차단 방법은 `deploy/aws/az-fault.sh`에 있다.

[^13]: [`4ac2522` `docs/ha-design.md` L177-L197](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/docs/ha-design.md?plain=1#L177-L197). 재현은 Kafka 4.1.1, 기본 `broker.session.timeout.ms` 9초로 했다.

[^14]: [yceffort/ws-trade-server `9165499` `src/ha/socket.rs` L171-L178](https://github.com/yceffort/ws-trade-server/blob/916549983c3f0dd6ba1d7a2a71df2a9e5a983ad1/src/ha/socket.rs#L171-L178)

[^15]: [`4ac2522` `docs/ha-capacity.md` L98-L114](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/docs/ha-capacity.md?plain=1#L98-L114). 합성 upstream이 연결마다 10ms마다 450바이트 프레임을 보내는 조건이고, AWS c7g에서는 500 연결에 1.0코어였으므로 코어당 한계는 기계마다 다르다.

[^16]: [PR #102](https://github.com/yceffort/ws-trade-server/pull/102). 결정의 근거는 [`4ac2522` `docs/ha-design.md` L193-L195](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/docs/ha-design.md?plain=1#L193-L195)에 있다.

[^17]: [yceffort/ws-trade-server `4ac2522` `src/ha/socket.rs` L174-L188](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/src/ha/socket.rs#L174-L188). 30초는 같은 파일 [L34](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/src/ha/socket.rs#L34)의 `STALE_GRACE`다.

[^18]: [AWS 문서, Network Load Balancer의 Registered targets](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#registered-targets). 원문은 "The load balancer stops routing traffic to a target as soon as it is deregistered."와 "The target enters the `draining` state until in-flight requests have completed."이고, 이번 구성의 등록 해제 지연은 기본값인 300초였다.

[^19]: [`4ac2522` `deploy/aws/README.md` L32-L38](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/deploy/aws/README.md?plain=1#L32-L38). NetworkPolicy의 허용과 거부 결과는 `bench/results/ha/aws-network-policy.txt`에 있다.

[^20]: [`4ac2522` `deploy/aws/README.md` L43](https://github.com/yceffort/ws-trade-server/blob/4ac25225b1e00a971bb4f1a4afa379cbe954ff46/deploy/aws/README.md?plain=1#L43)
