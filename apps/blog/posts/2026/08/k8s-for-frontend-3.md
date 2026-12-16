---
title: '<em>트래픽</em>은 어떻게 내 파드에 도착하는가: ClusterIP부터 port-forward까지'
tags:
  - kubernetes
  - networking
  - devops
  - debugging
published: true
date: 2026-08-06 23:00:00
updated: 2026-12-16 16:23:29
description: 'Service의 ClusterIP는 어느 기계에도 붙어 있지 않은 IP인데 curl 요청은 어떻게 파드에 도착할까. kind 클러스터에서 iptables 규칙과 conntrack, EndpointSlice, 클러스터 DNS의 ndots, Gateway, port-forward를 차례로 확인하며 요청 경로 따라가기'
series: '프론트엔드 개발자가 알아야 할 쿠버네티스'
seriesOrder: 3
art:
  undraw: data-transfer
  layout: columns
  hue: blue
  tone: dark
  hero: 'ClusterIP'
---

## Table of Contents

## 첫 명령부터 어긋난 ping 실험

[2편](/2026/08/k8s-for-frontend-2)의 마지막 문장에서 약속을 하나 했다. `kubectl get svc`가 보여주는 ClusterIP(여러 파드를 대표하는 클러스터 내부 주소)는 ping에도 응답하지 않아야 하는데, 어떻게 트래픽이 파드까지 가는지 직접 확인하겠다는 내용이었다. 클러스터 안에 디버그 파드를 하나 띄우고, 우리 Service의 ClusterIP인 10.96.35.226부터 확인했다.

```bash
$ kubectl exec debug -- curl -s http://10.96.35.226/api/health
{"ok":true,"pod":"k8s-fe-lab-5cfb6b8744-qppld"}
```

curl은 잘 된다. 응답에 파드 이름까지 실려 온다. 1편에 어떤 기계나 프로세스에도 붙어 있지 않아 ping에도 응답하지 않아야 하는 가상 주소라고 적어 두었으니, ping은 실패할 것으로 예상했다.

```bash
$ kubectl exec debug -- ping -c 3 10.96.35.226
64 bytes from 10.96.35.226: seq=0 ttl=62 time=0.203 ms
64 bytes from 10.96.35.226: seq=1 ttl=62 time=0.506 ms
64 bytes from 10.96.35.226: seq=2 ttl=62 time=0.716 ms
3 packets transmitted, 3 packets received, 0% packet loss
```

그런데 ping에도 응답이 온다. 두 편에 걸쳐 예고한 실험인데 첫 명령부터 예상과 달랐다. 당황해서 어떤 Service에도 할당되지 않은 10.96.222.222에 ping을 쳐 봤다. 역시 응답한다. 인터넷에서 응답할 호스트가 없어야 하는 주소도 확인했다. 198.51.100.7은 RFC 5737이 문서 예시용으로 예약해 둔 대역(TEST-NET-2)이라,[^1] 인터넷 어디에도 이 주소로 응답하는 호스트가 있어서는 안 된다.

```bash
$ kubectl exec debug -- ping -c 3 198.51.100.7
64 bytes from 198.51.100.7: seq=0 ttl=62 time=0.147 ms
3 packets transmitted, 3 packets received, 0% packet loss
```

이 주소에서도 응답이 왔다. 전부 같은 ttl=62, 1ms 미만이다. 어느 IP든 0.5ms 만에 응답하는 것처럼 보이는 이유는 실험 환경에 있었다. 이 실험은 macOS 위의 colima VM에서 실행하는데, colima의 유저모드 네트워크 게이트웨이가 사실상 모든 목적지의 ICMP echo에 대신 응답한다. 리눅스에 도커를 직접 올린 환경에는 이렇게 대신 응답하는 장치가 없어서, 같은 명령이 예상대로 타임아웃으로 끝나는 것으로 알려져 있다. ping의 성공과 실패는 환경에 따라 달라지므로, 이 결과로 ClusterIP의 동작을 설명할 수는 없었다.

curl에서는 차이가 있었다. 실제 ClusterIP에는 200이 오지만 미할당 IP에는 5초를 기다려도 아무것도 오지 않는다. ping과 달리 curl로는 두 주소를 구분할 수 있었다. 그래서 어느 기계에도 붙어 있지 않은 IP에 curl은 어떻게 닿는지 확인하기로 했다. 겉으로 보이는 동작에 그치지 않고 규칙의 원문을 열어 확인하려 한다. 분배의 단위(conntrack), 트래픽 대상 명단(EndpointSlice), 이름의 해석(클러스터 DNS), 외부 요청의 진입점(Gateway), 그리고 그 전부를 우회하는 터널(port-forward)까지 다룬다. 시작부터 실험 환경 때문에 예상과 다른 결과가 나온 상황은 마지막 절에서 다룰 "로컬에선 됐는데"와도 닮아 있다.

이 글은 "프론트엔드 개발자가 알아야 할 쿠버네티스" 시리즈의 세 번째 편이다. 앞 편을 읽지 않았어도 따라올 수 있도록 필요한 용어는 아래 표에 먼저 풀어 두었다. 더 자세한 설명은 [1편의 개념 지도](/2026/08/k8s-for-frontend-1)에, 파드와 컨테이너의 실체는 [2편](/2026/08/k8s-for-frontend-2)에 있다.

> 측정 환경: Apple M5 macOS 위의 colima VM(4 CPU/8GB), kind v0.32.0(kindest/node v1.36.1, Kubernetes v1.36.1), kube-proxy는 kind 기본값인 iptables 모드, 노드의 iptables는 v1.8.11(nf_tables), 앱은 Next.js 16.2.12 standalone(node:24-slim, Node v24.19.0, glibc)이다. LoadBalancer와 Gateway는 cloud-provider-kind v0.11.1과 Gateway API CRD v1.5.1로 구성했다. 배포 구성은 [2편](/2026/08/k8s-for-frontend-2)에서 세 가지가 달라졌다. Deployment는 2레플리카에서 3레플리카로 늘렸고, readiness probe는 `/api/health`를 5초 간격으로 본다(periodSeconds 5. 2편 매니페스트는 기본값인 10초였다). 그리고 2편까지는 만들지 않았던 Service를 이번에 추가했다. `app: k8s-fe-lab` 레이블의 파드들을 셀렉터로 묶어 port 80을 targetPort 3000에 연결하는 ClusterIP 타입이고, 본문의 10.96.35.226이 이 Service가 할당받은 주소다.
>
> 재현할 때 유의할 점이 두 가지 있다. colima의 유저모드 네트워크는 위에서 본 것처럼 모든 ICMP에 대신 응답하고, 앱 컨테이너(node:24-slim)에는 ping/curl/dig가 없어서 진단 도구를 담은 debug 파드와 Node 기준 실측(fetch, `dns.lookup`)용 client 파드를 따로 띄웠다.
>
> 요청을 나눠 보낸 실험의 횟수는 각 표에 적었고, 규칙 덤프와 readiness 전환, DNS 조회는 한 번씩 측정했다. readiness 전환 표에서 EndpointSlice와 iptables 규칙의 시각은 약 0.2초 간격으로 관찰한 값이고, 파드의 Ready 시각은 쿠버네티스가 초 단위로 기록한 값이다. 측정 스크립트와 결과는 [blog-experiments `e8dff59` k8s-for-frontend](https://github.com/yceffort/blog-experiments/tree/e8dff59c23f73e9c75017ab3c3fbd76cde0f87c1/k8s-for-frontend)에 있다.

### 이 글에 나오는 용어

| 용어                | 뜻                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 파드                | 앱 컨테이너를 담아 띄우고 내리는 단위. 이 글에서는 Next.js 서버 하나가 파드 하나다                                                                                       |
| Service와 ClusterIP | Service는 여러 파드 앞에 고정된 접속 지점을 만드는 객체이고, ClusterIP는 그 접속 지점의 클러스터 내부용 주소다(주소 없이 이름만 바꿔 주는 ExternalName 같은 예외도 있다) |
| kube-proxy          | 노드(서버)마다 하나씩 있는 프로그램. Service로 온 패킷을 파드로 보내는 규칙을 그 노드에 적어 둔다                                                                        |
| DNAT                | 패킷의 목적지 주소를 다른 주소로 바꾸는 것                                                                                                                               |
| conntrack           | 리눅스 커널이 연결마다 어느 목적지로 보냈는지 기억해 두는 표                                                                                                             |
| EndpointSlice       | Service 뒤에 있는 파드 주소 명단. 주소마다 요청을 받아도 되는지(ready)가 함께 적힌다                                                                                     |
| readiness probe     | 노드의 kubelet(파드를 띄우고 내리는 프로그램)이 파드가 요청을 받을 준비가 됐는지 주기적으로 확인하는 검사                                                                |
| ndots               | 이름 끝에 점이 없고 이름 안의 점이 이 개수보다 적으면, 정해진 접미사를 붙인 이름부터 조회하게 하는 설정                                                                  |
| Gateway             | 클러스터 바깥의 요청이 들어오는 입구를 정의하는 객체                                                                                                                     |
| port-forward        | 개발 장비의 포트를 파드 하나에 직접 연결해 주는 kubectl 명령                                                                                                             |

요청이 파드에 닿는 길을 다섯 군데에서 확인한다. 구성도의 번호는 본문 순서와 같다. 1번은 ClusterIP가 파드로 바뀌는 규칙과 분배, 2번은 파드 명단, 3번은 이름 해석, 4번은 바깥에서 들어오는 문, 5번은 이 모두를 우회하는 port-forward 터널이다.

<LiveDemo src="/demos/k8s-for-frontend-3/index.html?view=map" title="요청이 파드에 닿는 길에서 확인할 다섯 곳: 규칙과 분배(1), 파드 명단(2), 이름 해석(3), 바깥에서 들어오는 문(4), port-forward 터널(5)" aspectRatio="400 / 213" maxHeight={298} />

## 규칙으로만 존재하는 IP

1편에서 kube-proxy를 "파드로 트래픽이 찾아올 수 있게 각 노드의 네트워크 규칙을 관리한다"라고만 적고 넘어갔다. ClusterIP는 바로 그 규칙으로 구현되므로, 여기서는 실제 규칙을 확인한다.

kind의 노드는 도커 컨테이너이므로(2편), `docker exec`로 노드에 들어가 NAT(패킷의 주소를 바꿔 쓰는 커널의 규칙) 규칙을 직접 덤프할 수 있다. 노드의 iptables(리눅스 커널의 패킷 처리 규칙을 관리하는 도구) 규칙에서 우리 Service를 찾으면 이렇게 나온다.

```text
$ docker exec k8s-fe-lab-worker iptables-save -t nat | grep 10.96.35.226
-A KUBE-SERVICES -d 10.96.35.226/32 -p tcp -m comment --comment "default/k8s-fe-lab cluster IP"
   -m tcp --dport 80 -j KUBE-SVC-ISVZ3COTGREXVRO2
```

규칙 한 줄을 나눠 읽으면 이렇다.

| 조각                           | 뜻                                                                    |
| ------------------------------ | --------------------------------------------------------------------- |
| `-A KUBE-SERVICES`             | KUBE-SERVICES 체인(규칙을 순서대로 모아 둔 목록)에 들어 있는 규칙이다 |
| `-d 10.96.35.226/32`           | 목적지가 이 주소 하나인 패킷에 적용한다                               |
| `-p tcp`, `--dport 80`         | 그중 TCP 80 포트로 가는 패킷에만 적용한다                             |
| `-m comment --comment "..."`   | kube-proxy가 적어 둔 메모다. 동작에는 영향을 주지 않는다              |
| `-j KUBE-SVC-ISVZ3COTGREXVRO2` | 조건에 맞으면 이 체인으로 넘긴다                                      |

즉 목적지가 10.96.35.226이고 TCP 80 포트인 패킷을 `KUBE-SVC-ISVZ3COTGREXVRO2`라는 체인으로 넘기라는 규칙이다. 아래는 그 체인의 내용으로, 이 시리즈를 준비하며 가장 인상 깊게 본 규칙이다. `#`으로 시작하는 줄은 설명을 위해 붙였다.

```text
# 출발지 주소를 바꿀 패킷에 표시를 남기는 KUBE-MARK-MASQ 규칙 한 줄은 생략했다

# 1/3 확률로 첫째 파드(10.244.1.12)를 고른다
-A KUBE-SVC-ISVZ3COTGREXVRO2 -m comment --comment "default/k8s-fe-lab -> 10.244.1.12:3000"
   -m statistic --mode random --probability 0.33333333349 -j KUBE-SEP-FRMIQDBY5TTCZ5G3

# 남은 패킷 중 절반은 둘째 파드(10.244.1.13)로 보낸다
-A KUBE-SVC-ISVZ3COTGREXVRO2 -m comment --comment "default/k8s-fe-lab -> 10.244.1.13:3000"
   -m statistic --mode random --probability 0.50000000000 -j KUBE-SEP-DIIQGOM6OBXKX6MD

# 나머지는 조건 없이 셋째 파드(10.244.2.11)로 보낸다
-A KUBE-SVC-ISVZ3COTGREXVRO2 -m comment --comment "default/k8s-fe-lab -> 10.244.2.11:3000"
   -j KUBE-SEP-5SCZPP47RXDJDPM7
```

3레플리카의 로드밸런싱은 이 세 줄로 처리한다. 첫 규칙에서 1/3 확률로 첫 파드를 고르고, 남은 2/3 중 절반(0.5)은 둘째 파드, 나머지는 무조건 셋째 파드로 보낸다. 확률을 단계적으로 나눠서 결과적으로 각 파드가 1/3씩 받는 구조다.[^2] 규칙 주석에 대상 파드 IP까지 적혀 있어서, 이 덤프만으로 어느 파드로 갈 수 있는지 알 수 있다. 각 KUBE-SEP 체인에서는 DNAT로 목적지 주소를 바꾼다.

```text
# 목적지를 첫째 파드의 주소와 포트로 바꾼다
-A KUBE-SEP-FRMIQDBY5TTCZ5G3 -p tcp -m comment --comment "default/k8s-fe-lab"
   -m tcp -j DNAT --to-destination 10.244.1.12:3000
```

curl이 10.96.35.226에 닿는 것처럼 보였던 이유는 그 주소로 가는 패킷이 노드를 지날 때 커널이 목적지를 파드 IP로 바꿔 쓰기 때문이다. ClusterIP라는 기계는 어디에도 없고, 각 노드의 NAT 규칙 안에 문자열로만 존재한다. 그 규칙을 Service와 파드 목록의 변화에 맞춰 계속 다시 쓰는 프로세스가 kube-proxy다.

<LiveDemo src="/demos/k8s-for-frontend-3/index.html?view=dnat" title="ClusterIP로 보낸 패킷은 노드를 지날 때 목적지가 파드 주소로 바뀐다" aspectRatio="400 / 226" maxHeight={314} />

ping이 (대신 응답하는 장치가 없는 환경에서) 실패하는 이유도 같은 덤프에서 확인된다. NAT 테이블 전체에서 프로토콜 매칭을 세어 보면 TCP/UDP 포트 매칭 규칙이 18개, ICMP를 매칭하는 규칙은 0개다. ping이 쓰는 ICMP 패킷은 위의 어떤 규칙에도 해당하지 않아 목적지 주소가 바뀌지 않고, 목적지 10.96.35.226에는 응답할 실체가 없다. "TCP 80 포트"로 한정된 규칙이 있어서 curl에는 응답이 오지만 ping에는 오지 않는다.

이 iptables 모드는 v1.36 기준으로도 리눅스에서 kube-proxy의 기본값이다. 이를 이을 [nftables 모드](https://kubernetes.io/blog/2025/02/28/nftables-kube-proxy/)가 v1.33에서 GA가 됐지만 기본값은 바뀌지 않았고, 한때 대안으로 꼽히던 IPVS 모드는 v1.35에서 폐기 예정(deprecated)이 됐다. v1.36에도 시작할 때 경고를 남길 뿐 그대로 들어 있지만, [쿠버네티스 블로그의 공지](https://kubernetes.io/blog/2026/11/16/ipvs-removal/)에는 v1.40에서 제거할 계획이라고 적혀 있다. [KEP-5495](https://github.com/kubernetes/enhancements/blob/master/keps/sig-network/5495-deprecate-ipvs-mode-in-kube-proxy/README.md)의 일정은 더 자세해서, v1.40에서 기본으로 꺼지고 v1.43에서 코드가 삭제된다. 그래서 이 글은 iptables 모드만 다룬다. 다만 아직 IPVS 모드로 운영하는 클러스터에서는 ClusterIP가 노드의 더미 인터페이스에 실제로 바인드되어 ping에 응답한다. "ClusterIP는 ping이 안 된다"는 말도 모드에 따라 달라진다.

노드의 iptables 버전은 v1.8.11(nf_tables)이다. 이 버전의 iptables 명령은 호환 계층을 통해 커널의 nftables 하위 시스템에 규칙을 쓴다. 실제로 nft 명령으로 같은 체인을 열면 동일한 규칙이 nft 문법으로 보이고, 첫 줄에 이런 경고가 나온다.

```text
$ docker exec k8s-fe-lab-worker nft list chain ip nat KUBE-SERVICES
# Warning: table ip nat is managed by iptables-nft, do not touch!
```

"kube-proxy의 iptables 모드"와 "커널의 nftables"는 서로 다른 수준의 이야기다. iptables 모드에서도 커널 안에서는 nftables로 규칙을 처리한다. kube-proxy의 nftables 모드는 이 호환 계층 없이 nftables API를 직접 쓰도록 다시 구현했다.

> **단서 노트**: ClusterIP는 어느 기계에도 없고, 각 노드의 NAT 규칙 안에만 있다. curl이 닿는 것은 커널이 목적지를 파드 IP로 바꿔 쓰기 때문이고, ping에 응답이 없는 것은 규칙이 TCP 80만 매칭하기 때문이다.

## 쉬어가기: 전화기 없는 대표번호

회사 대표번호로 전화를 걸면 실제로는 상담원 중 한 명에게 연결되는데, 대표번호에 해당하는 전화기가 따로 있는 것은 아니다. ClusterIP가 그 대표번호다. 교환대에서 어느 내선으로 연결할지 정하는 규칙표는 앞서 본 iptables의 확률 규칙에 해당한다. 규칙표는 그날 근무 중인 상담원 명단(EndpointSlice)이 바뀔 때마다 담당자(kube-proxy)가 고쳐 쓴다. 이 비유에서 덧붙일 부분이 두 가지 있다. 일단 연결된 통화는 끊길 때까지 교환대를 다시 거치지 않는다(다음 절의 conntrack). 전화번호부는 번호를 알려줄 뿐 통화 자체에는 관여하지 않는다(세 절 뒤의 클러스터 DNS).

## 분배는 커넥션 단위로 일어난다: keep-alive와 conntrack

앞 절의 확률 규칙을 보면 요청이 파드 세 개에 고르게 분배될 것 같지만, 실제로 BFF(프론트엔드 팀이 관리하는 API 중간 서버)를 운영하다 보면 파드 하나에만 부하가 몰리는 경우가 있다. 이 상황을 클러스터 안의 클라이언트 파드에서 직접 재현해 봤다. Node.js의 내장 fetch로 Service에 30번 연속 요청을 보내고, 응답에 실린 파드 이름을 세는 실험이다.

| 호출 방식 (모두 같은 Service, 3레플리카)   | 파드별 응답 수        |
| ------------------------------------------ | --------------------- |
| 단일 Node 프로세스에서 fetch 30회 연속     | **30 / 0 / 0**        |
| 요청마다 새 프로세스(새 TCP 커넥션)로 21회 | 9 / 6 / 6             |
| 단일 프로세스, 요청 간격 4.5초로 8회       | 4 / 3 / 1 (매번 섞임) |

<LiveDemo src="/demos/k8s-for-frontend-3/index.html?view=skew" title="이미 맺은 연결을 재사용한 요청 30번은 모두 한 파드로 갔다. 점 하나가 요청 하나다" aspectRatio="400 / 198" maxHeight={278} />

첫 행에서는 30번의 요청이 전부 한 파드로 갔다. 확률 규칙은 정상적으로 동작하지만 **커넥션 단위로** 적용된다. iptables의 NAT는 커넥션의 첫 패킷에만 적용되고,[^3] 커널은 그 결정을 conntrack(연결 추적 테이블)에 기록해 뒀다가 같은 커넥션의 나머지 패킷을 전부 같은 파드로 보낸다. 노드에서 그 테이블을 열면 어느 파드로 보냈는지 확인할 수 있다.

```text
$ docker exec k8s-fe-lab-worker conntrack -L -d 10.96.35.226
tcp  ESTABLISHED src=10.244.1.9 dst=10.96.35.226 sport=45364 dport=80
     src=10.244.1.13 dst=10.244.1.9 sport=3000 dport=45364 [ASSURED]
```

클라이언트(10.244.1.9)가 ClusterIP로 보낸 커넥션의 목적지가 파드 10.244.1.13으로 변환되어 고정돼 있다(연결 중인 커넥션을 확인하려고 2초 간격으로 호출하는 동안 캡처했다. 요청이 끝난 직후에 확인하면 같은 엔트리가 TIME_WAIT 상태로 남아 있다).

30번의 요청이 한 파드로 몰린 이유는 Node의 fetch를 구현하는 undici가[^4] 기본으로 keep-alive 커넥션 풀을 쓰기 때문이다. 직후의 conntrack에는 이 실험이 만든 커넥션이 두 개만 남아 있었고, 이번에는 둘 다 같은 파드로 연결돼 있었다. 커넥션마다 목적지가 따로 정해지므로 두 커넥션이 서로 다른 파드로 나뉠 수도 있지만, 요청이 30번이어도 목적지를 고르는 일은 두 번뿐이라는 점은 같다. 쓰지 않는 커넥션을 유지하는 시간([keepAliveTimeout](https://github.com/nodejs/undici/blob/v7.29.0/docs/docs/api/Client.md), Node v24.19.0 내장 undici v7.29.0 기준)은 기본 4초다. SSR이나 BFF처럼 같은 내부 API를 계속 부르는 서버에서는 요청 간격이 4초를 넘기 어려우니, 이미 맺은 커넥션이 계속 재사용된다. 표의 셋째 행처럼 요청 간격을 4.5초로 벌리자 요청이 여러 파드로 분배됐다.

커넥션을 오래 유지하는 클라이언트에서는 Service의 로드밸런싱이 사실상 동작하지 않는다. 레플리카를 늘려도 기존 커넥션은 옮겨가지 않고, BFF 인스턴스 수가 적으면 뒷단 파드 몇 개에 부하가 쏠린다. 이 쏠림은 gRPC처럼 커넥션을 더 오래 쓰는 프로토콜에서 더 심해지는 것으로 [잘 알려져 있고](https://learnkube.com/kubernetes-long-lived-connections), 커넥션 수명을 제한하거나 클라이언트가 파드 목록을 보고 직접 분배하는 방법으로 해결할 수 있다. 서비스 메시처럼 요청 단위로 프록시하는 계층을 두는 방법도 있다. 어떤 방법을 고르든 Service가 요청을 고르게 분배할 것이라고 가정하기는 어렵다.

대조군은 요청마다 새 프로세스를 실행해서 만들었다. `Connection: close` 헤더를 넣거나 요청마다 새 dispatcher(undici의 Agent)를 넘기는 방법도 있지만, 앞선 요청이 풀에 남긴 커넥션의 영향을 확실하게 없애기에는 이 방법이 가장 단순했다.

> **단서 노트**: 분배는 커넥션을 맺을 때 한 번만 일어나고, conntrack이 그 결정을 커넥션이 끝날 때까지 고정한다. keep-alive가 기본인 Node fetch의 연속 호출은 그래서 한 파드로 쏠린다.

## readiness 전환 타임라인: EndpointSlice

지금까지는 파드 세 개가 모두 정상인 상태였다. 이번에는 그중 하나가 요청을 받을 준비가 되지 않았을 때의 동작을 확인한다. 그 전에 1편에서 소개한 Endpoints를 kubectl로 조회하면 경고가 하나 나온다.

```text
$ kubectl get endpoints
Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice
```

1편에서 Service의 대상 목록으로 소개한 Endpoints는 v1.33부터 공식적으로 폐기 예정이 된 [구세대 API](https://kubernetes.io/blog/2025/04/24/endpoints-deprecation/)다. 오브젝트는 계속 존재하고 데이터도 갱신되지만, 표준은 EndpointSlice로 넘어갔다. 그래서 이 글의 실측은 전부 EndpointSlice 기준으로 진행한다.

readiness에 실패한 파드는 명단에서 빠진다고 생각하기 쉬운데, EndpointSlice를 확인해 보니 그렇지 않았다. 엔드포인트는 목록에 그대로 남고, `ready`와 `serving` 조건이 false로 바뀔 뿐이다. 조건은 ready(새 연결을 보내도 되는가), serving(종료 여부와 무관하게 readiness 검사를 통과했는가), terminating(종료 중인가)의 셋인데,[^5] terminating은 파드가 종료되는 경우라 [다음 편](/2026/08/k8s-for-frontend-4)에서 다루고, 이번 편은 실행 중인 파드의 ready 전환만 다룬다.

그 전환에 시간이 얼마나 걸리는지 측정했다. 예제 앱에 `/api/toggle?ready=false`를 추가해서, 프로세스는 정상적으로 실행되는 상태에서 readiness probe에만 503을 반환하게 했다. 이렇게 하면 실험자가 실패의 시작 시각(T0)을 정할 수 있다. 동시에 클러스터 안에서 요청마다 새 커넥션을 여는 트래픽을 120ms 간격으로 계속 보내면서(앞 절에서 본 대로, keep-alive 커넥션은 분배가 고정되어 이런 관찰에 쓸 수 없다), EndpointSlice의 ready 조건과 노드의 KUBE-SEP 규칙 존재 여부를 약 0.2초 간격(150ms 대기에 명령 실행 시간이 더해진 실측 간격)으로 관찰했다. probe는 5초 간격이고, 연속 3회 실패해야 NotReady가 되는 기본값(failureThreshold 3) 그대로다.

| 사건 (탈락 방향)                            | 시각 (실측) | T0 기준  |
| ------------------------------------------- | ----------- | -------- |
| `/api/health`가 503을 돌려주기 시작 (T0)    | 13:46:36.4  | 0초      |
| kubelet이 3연속 실패 확인, 파드 Ready=False | 13:46:47    | +10.6초  |
| 해당 파드로의 마지막 실트래픽 관찰          | 13:46:47.3  | +10.9초  |
| 노드의 KUBE-SEP 규칙(DNAT 대상) 소멸 관찰   | 13:46:47.7  | +11.35초 |
| EndpointSlice `ready=false` 관찰            | 13:46:47.7  | +11.35초 |

마지막 두 관찰은 6ms 차이라 폴링 해상도로는 선후를 구분할 수 없고, 사실상 동시에 일어났다고 봐야 한다(인과 순서로는 슬라이스 갱신이 먼저다). 11초 남짓 중 10.6초가 probe의 감지 창(5초 간격 x 3연속 실패)이었고, kubelet의 판정에서 EndpointSlice 갱신, kube-proxy의 규칙 재작성, 실제 트래픽 이탈까지의 전파는 전부 같은 1초 안에서 끝났다. 이 중 파드 상태가 바뀐 때부터 규칙에 반영될 때까지는 쿠버네티스의 공식 SLI(Service Level Indicator, 서비스 품질을 측정하는 지표)인 [in-cluster network programming latency](https://github.com/kubernetes/community/blob/master/sig-scalability/slos/network_programming_latency.md)로 정의된 구간이다. kube-proxy는 그 지연을 노드 안 127.0.0.1:10249에 히스토그램 메트릭으로 노출한다. 이번 실험의 전환 두 번 동안 그 카운트가 38에서 40으로 늘었고 누적 합은 1.52초 늘었으므로, 파드 상태가 바뀐 뒤 규칙에 반영되기까지 한 번에 평균 0.76초가 걸렸다. 이 지연을 줄이려면 클러스터보다 probe 설정을 먼저 확인하는 편이 낫겠다.

복귀 방향도 같은 방법으로 측정했다.

| 사건 (복귀 방향)                                | 시각 (실측) | T1 기준 |
| ----------------------------------------------- | ----------- | ------- |
| `/api/health`가 200을 돌려주기 시작 (T1)        | 13:47:08.5  | 0초     |
| 파드 Ready=True                                 | 13:47:12    | +3.5초  |
| EndpointSlice `ready=true` + KUBE-SEP 규칙 복원 | 13:47:12.8  | +4.3초  |
| 해당 파드로의 첫 실트래픽 복귀                  | 13:47:12.8  | +4.3초  |

탈락에는 11초, 복귀에는 4초가 걸렸다. 이 비대칭은 기본값에 의도적으로 들어 있다. 탈락은 연속 3회 실패(failureThreshold 3)를 요구하지만 복귀는 성공 1회(successThreshold 1)면 충분하다.[^6] 트래픽에서 제외할 때는 신중하게 판단하고, 복귀시킬 때는 빠르게 처리하려는 설정으로 읽힌다. 참고로 readiness probe는 liveness와 달리 successThreshold를 1보다 크게 줄 수 있어서, 복귀 조건을 더 엄격하게 해 잦은 상태 전환(flapping)을 줄일 수도 있다.

이 전환 실험 동안 보낸 826개의 요청 중 **에러는 0개였다.** readiness 실패로 파드가 제외되면 새 커넥션은 그 파드로 가지 않지만, 이미 진행 중인 요청은 중단되지 않는다. 다만 에러 0이라는 결과에는 실험 조건도 영향을 줬다. 이 실험은 probe 응답만 503으로 바꿨을 뿐 앱은 내내 정상이어서, 감지 창 10.6초 동안 그 파드로 간 요청들도 전부 200을 받았다. 파드가 실제로 고장 난 상황이라면 이 감지 창이 에러가 발생하는 구간이 된다. 여기서 확인한 범위는 전환 메커니즘 자체로 요청이 유실되지는 않는다는 데까지다. 배포 때마다 5xx가 발생하는 문제는 파드가 종료될 때의 별도 경쟁 조건에서 나온다. 이 상황은 [파드의 삶과 죽음 편](/2026/08/k8s-for-frontend-4)에서 재현한다.

> **단서 노트**: readiness에 실패해도 파드는 명단에 남고 EndpointSlice의 조건만 바뀐다. 지연의 대부분은 probe 감지 창이고, 전파는 1초 미만이다. 탈락(3연속 실패)과 복귀(1회 성공)는 의도된 비대칭이다.

## 표기에 따라 달라지는 DNS 쿼리 수: 클러스터 DNS와 ndots

지금까지 클라이언트는 ClusterIP 숫자를 직접 썼지만, 실제 코드는 `http://internal-api` 같은 이름을 쓴다. 같은 Service라도 이름을 어떻게 표기하느냐에 따라 DNS 왕복 수가 4배까지 차이 난다. 파드 안의 리졸버 설정 파일에서 그 이유를 확인할 수 있다.

```text
$ kubectl exec client -- cat /etc/resolv.conf
search default.svc.cluster.local svc.cluster.local cluster.local
nameserver 10.96.0.10
options ndots:5
```

nameserver는 클러스터 DNS(CoreDNS)의 ClusterIP다. 쿼리 수는 search와 ndots 설정의 조합에 따라 달라진다. search는 이름 조회가 실패(NXDOMAIN, 그런 이름은 없다는 응답)했을 때 뒤에 붙여 볼 접미사 목록이고, ndots:5는 "점이 5개 미만인 이름은 완전한 이름이 아닐 수 있으니 search 접미사부터 붙여 보라"는 지시다.[^7] 점이 5개 이상인 도메인은 흔치 않으므로, 파드 안에서 조회하는 거의 모든 이름이 search 순회를 거치게 된다.

실제로 몇 번 조회하는지 확인하려고 CoreDNS의 log 플러그인을 켜서 쿼리를 모두 세었다. 조회는 glibc 파드의 Node `dns.lookup`(HTTP 클라이언트가 실제로 사용하는 경로)으로 했고, A와 AAAA 레코드가 병렬로 나가므로 이름 시도 1번이 쿼리 2개다.

| 같은 Service의 표기                       | 이름 시도 | DNS 쿼리 | NXDOMAIN | 조회 지연 |
| ----------------------------------------- | --------- | -------- | -------- | --------- |
| `internal-api`                            | 1         | 2        | 0        | 2.4ms     |
| `internal-api.default`                    | 2         | 4        | 2        | 2.5ms     |
| `internal-api.default.svc.cluster.local`  | **4**     | **8**    | **6**    | 2.8ms     |
| `internal-api.default.svc.cluster.local.` | 1         | 2        | 0        | 2.3ms     |

셋째 행에서는 흔히 "정식 이름"이라 부르는 FQDN(fully qualified domain name, 도메인 전체를 끝까지 적은 이름)을 조회할 때 쿼리가 가장 많이 발생했다. 점이 4개라 ndots:5의 기준에 미달하고, 그래서 search 접미사 세 개를 전부 붙여 NXDOMAIN을 세 번 받은 뒤에야 원래 이름을 시도하기 때문이다. 반대로 단축명은 첫 search 후보에서 바로 적중하고, 끝에 점을 붙인 이름(trailing dot)은 절대 이름으로 취급되어 search를 아예 건너뛴다. 클러스터 안에서는 지연 차이가 ms 단위에서 안 보일 만큼 작지만(클러스터 내부 이름은 CoreDNS가 원본 데이터를 가지고 있어 바로 응답한다), 쿼리 수는 표 그대로 4배다.

외부 도메인을 조회할 때도 쿼리가 늘어난다. 같은 방법으로 `www.example.com`(점 2개)을 조회하면 search 후보 3개가 전부 NXDOMAIN, 마지막 절대 이름 시도까지 이름 4개 x A/AAAA = **쿼리 8개**가 나간다. 콜드 조회에 73.9ms가 걸렸고 끝에 점을 붙인 `www.example.com.`은 쿼리 2개에 2.3ms였는데, 이 차이를 증폭 탓으로 보기는 어렵다. 뒤의 조회는 직전 조회로 CoreDNS에 캐시가 생긴 웜 상태라 업스트림 왕복이 없었다. 이 환경의 search 접미사는 셋 다 cluster.local 하위라 NXDOMAIN 6개에도 CoreDNS가 바로 응답하므로, 실패한 조회에 드는 비용은 거의 없다. 73.9ms의 대부분은 마지막 절대 이름의 업스트림 왕복에서 나왔다. 쿼리 증폭이 지연과 안정성 문제로 이어지는 경우는 EKS처럼 노드의 search를 상속받아 접미사 붙은 실패 조회까지 업스트림으로 포워딩되는 환경이나 UDP 유실로 재시도가 겹칠 때다. 그런 조건이 아니어도 CoreDNS가 받는 쿼리는 4배가 된다.

측정할 때 주의할 점도 두 개 있다. 처음에 dig로 시도했다가 증폭이 전혀 재현되지 않아 한참을 헤맸는데, dig는 기본으로 search 목록을 쓰지 않는다(`+search`를 붙여야 한다). 그리고 CoreDNS 설정에 `cache 30`이 있어 응답이 30초 캐시되므로, 반복 측정은 콜드와 웜을 구분해야 한다(이 kind 환경의 기본 Corefile은 cluster.local 이름의 캐시를 꺼 두고 있어서, 캐시를 타는 것은 외부 이름뿐이다). log 플러그인은 성능 비용 경고가 있으니 측정이 끝나면 빼는 것이 안전하다.

Node.js에서는 커넥션을 여는 시점과 DNS 조회 방식도 영향을 준다. 조회는 요청마다 일어나지 않고, 커넥션이 새로 열릴 때 일어난다. undici의 keep-alive 덕에 평상시에는 조회가 드물다가, 트래픽 스파이크나 뒷단 재배포로 커넥션이 한꺼번에 새로 열리는 순간 조회가 몰린다. 조회마다 ndots 때문에 최대 8쿼리가 발생한다. `dns.lookup`은 [libuv 스레드풀(기본 4개)에서 도는 동기 getaddrinfo](https://nodejs.org/api/dns.html)라 파일 IO와 스레드를 놓고 경쟁하고, Node 코어에는 DNS 캐시가 없어서 같은 이름도 매번 다시 조회한다.

원인에 따라 완화 방법도 다르다. 표기를 단축명이나 trailing dot으로 바꾸면 쿼리 수를 줄일 수 있다(외부 HTTPS 대상에는 trailing dot이 SNI(Server Name Indication, TLS 연결에서 접속하려는 서버 이름을 미리 알리는 확장)에 부작용을 만들 수 있어 내부 HTTP 호출에 한정하는 편이 안전하다). 파드 spec의 dnsConfig로 ndots를 낮추는 방법도 있다. keep-alive로 커넥션 수명을 늘리면 조회 빈도 자체가 줄어든다(다만 커넥션을 오래 유지할수록 앞 절에서 본 쏠림이 심해져, 조회는 줄고 분배는 나빠진다). 필요하면 undici의 dns 인터셉터 같은 애플리케이션 캐시를 붙일 수도 있다. 다만 musl(alpine) 이미지에서는 리졸버의 폴백 동작이 glibc와 달라, ndots를 낮추면 점 있는 내부 이름을 조회하지 못할 수 있다. 2편에서 마지막으로 이미지를 줄일 때 alpine을 썼으니 함께 적어 둔다. 이 절의 측정은 전부 glibc(node:24-slim) 기준이다.

외부 도메인에 클러스터 내부 이름을 붙여 주는 Service 타입인 ExternalName도 확인해 봤다. 프록시나 ClusterIP 없이 DNS가 CNAME 한 줄만 반환한다.

```text
$ kubectl exec debug -- dig +search external-api
external-api.default.svc.cluster.local. 5 IN CNAME example.com.
```

HTTPS에서는 코드가 호출한 이름(external-api.default.svc.cluster.local)과 TLS 서버에 설정된 이름(example.com)이 달라 문제가 된다. 실제로 이 이름으로 fetch를 시도하면 핸드셰이크가 거부된다(이 실험에서는 서버가 알 수 없는 SNI를 거절하는 `SSL/TLS_ALERT_HANDSHAKE_FAILURE`가 났다). 쿠버네티스 문서도 이 문제를 [공식적으로 경고](https://kubernetes.io/docs/concepts/services-networking/service/#externalname)하고 있어서, HTTPS 대상이라면 ExternalName보다 실제 도메인을 코드에 쓰는 편이 낫다고 생각한다. glibc의 A/AAAA 병렬 전송과 잘 알려진 간헐적 5초 지연, 그 완화책인 NodeLocal DNSCache는 이 글의 범위를 넘어가므로 [공식 문서](https://kubernetes.io/docs/tasks/administer-cluster/nodelocaldns/)를 참고 자료로 남긴다.

> **단서 노트**: ndots:5와 search 3개의 조합 때문에 이름을 어떻게 적느냐에 따라 쿼리 수가 달라진다. 단축명과 끝에 점을 붙인 이름은 2쿼리, 점 없는 정식 FQDN은 8쿼리이고, 외부 도메인 조회도 8쿼리로 늘어난다. 조회 빈도는 커넥션 단위라 스파이크 때 몰린다.

## 같은 URL, 다른 경로: 브라우저의 fetch와 SSR의 fetch

브라우저의 fetch와 SSR 서버 안의 fetch는 같은 코드처럼 보여도 완전히 다른 경로를 거친다. 이 시리즈에서 여러 번 언급한 내용을 앞 절에서 사용한 방법으로 실측했다.

실험을 위해 같은 앱 이미지를 `internal-api`라는 이름의 두 번째 Deployment와 Service로 하나 더 띄우고, 앱에 `/api/bff` 엔드포인트를 추가했다. SSR 서버가 `http://internal-api/api/info`를 서버 사이드 fetch로 부르고, 누가 응답했는지를 돌려주는 구성이다. 이 호출을 5번 반복하면서 앞 절들의 도구로 경로를 추적했다.

```text
{"via":"k8s-fe-lab-...-lhlf9","target":"http://internal-api","ms":9.3,"upstream":{"pod":"internal-api-...-2j92t"}}
{"via":"k8s-fe-lab-...-lhlf9","target":"http://internal-api","ms":3.0,"upstream":{"pod":"internal-api-...-2j92t"}}
```

세 가지를 확인했다. 이름 해석은 DNS 절의 첫 행 그대로였다. log 플러그인을 켠 채 호출해 보면, CoreDNS 로그에 앱 파드가 보낸 `internal-api.default.svc.cluster.local`의 A/AAAA 쿼리가 정확히 2개 남는다(단축명이라 첫 search 후보에서 적중했고, 권위 응답이라 각각 0.1ms 안에 끝났다). 커넥션은 internal-api의 ClusterIP(10.96.135.219)를 향했다. 노드의 KUBE-SVC 체인 패킷 카운터를 0으로 지우고 5회를 호출했더니 카운터가 정확히 1 올랐다. NAT 규칙은 커넥션의 첫 패킷만 세므로, 5번의 호출은 keep-alive 커넥션 하나로 처리됐다. 첫 호출만 9.3ms이고 나머지가 3ms인 것도 같은 이유다. 다섯 번의 응답도 전부 같은 internal-api 파드에서 왔으니, BFF의 내부 호출에서도 keep-alive 쏠림이 그대로 재현됐다.

같은 도메인을 브라우저에서 호출할 때는 이 중 어느 것도 일어나지 않는다. 이름은 사용자 단말의 리졸버와 퍼블릭 DNS가 해석하고(ndots와 무관하다), 요청은 CDN과 로드밸런서를 거쳐 다음 절에서 다룰 진입점으로 들어온다. 브라우저와 파드가 직접 연결되지는 않고, 파드로 가는 연결은 앞단의 프록시가 따로 만든다. 반대로 브라우저에서도 풀리는 퍼블릭 도메인이라 해도 SSR 안에서 부르는 순간에는 DNS 절의 www.example.com 실측처럼 8쿼리 순회가 일어난다. 아래 표처럼 같은 URL이라도 어디서 호출하느냐에 따라 경로가 달라진다.

| 구분        | 브라우저의 fetch             | SSR/BFF 안의 fetch                     |
| ----------- | ---------------------------- | -------------------------------------- |
| 이름 해석   | 단말 리졸버, 퍼블릭 DNS      | 파드 resolv.conf, search 순회, CoreDNS |
| 도달 경로   | CDN, LB, Gateway를 거쳐 유입 | ClusterIP DNAT로 파드 직행             |
| 분배 주체   | 문 앞의 프록시(다음 절)      | 발신 노드의 iptables + conntrack       |
| 쏠림의 원인 | 프록시 설정의 영역           | 클라이언트의 keep-alive                |

<LiveDemo src="/demos/k8s-for-frontend-3/index.html?view=two-fetch" title="브라우저의 fetch와 SSR 안의 fetch는 이름을 해석하는 곳도, 파드에 닿는 길도 다르다" aspectRatio="400 / 171" maxHeight={245} />

"로컬에선 됐는데"의 상당수가 이 표의 오른쪽 열에서 나온다. 브라우저에서 잘 되는 URL이 SSR에서 느리거나(ndots), SSR에서 잘 되는 내부 이름이 브라우저에서는 아예 존재하지 않는(클러스터 밖에서는 풀리지 않는 이름) 식이다.

> **단서 노트**: 같은 fetch라도 브라우저와 SSR은 이름을 해석하는 곳과 출발 지점, 거치는 경로가 다르다. SSR의 내부 호출은 이 글 앞 절들에서 확인한 과정(ndots, DNAT, conntrack)을 그대로 거친다.

## 클러스터 바깥에서 들어오는 길: Service 타입과 Gateway

1편에서는 클러스터 외부 요청의 진입점으로 Ingress를 소개했다. 그 사이 사실상의 표준 구현이던 ingress-nginx의 [은퇴가 2025년 11월에 발표](https://www.kubernetes.dev/blog/2025/11/12/ingress-nginx-retirement/)됐고, 2026년 3월에 저장소가 아카이브되면서 보안 패치도 중단됐다. 마지막 릴리스의 지원 범위가 Kubernetes 1.35까지라 이 실험 클러스터(v1.36)와도 맞지 않는다. 공식 권장 이전 경로는 [Gateway API](https://gateway-api.sigs.k8s.io/)다. 규칙을 리소스 세 종(GatewayClass는 구현체 선언, Gateway는 리스너, HTTPRoute는 라우팅 규칙)으로 나눈 후속 표준으로, 핵심 리소스는 v1.0(2023년)부터 GA였고 이 글 시점의 최신은 v1.6이다(이 글의 실측은 v1.5.1 CRD 기준). 다만 Ingress API 자체는 폐기되지 않았고 폐기 계획도 없다는 것이 공식 입장이라,[^8] 지금 운영 중인 Ingress가 당장 동작하지 않게 되는 것은 아니다. 지원이 종료된 대상은 특정 컨트롤러 구현이고, API는 그대로다.

그래서 이 글의 실측도 Gateway API로 했다. kind에서는 cloud-provider-kind라는 도구가 LoadBalancer와 Gateway를 함께 흉내 내 준다[^9](macOS에서 바이너리로 실행하면 sudo를 요구하는데, 도커 컨테이너로 띄우면 그 제약 없이 동작했다). 같은 파드들을 대상으로 LoadBalancer Service를 하나 만들면 이런 출력이 나온다.

```text
$ kubectl get svc k8s-fe-lab-lb
NAME            TYPE           CLUSTER-IP     EXTERNAL-IP   PORT(S)
k8s-fe-lab-lb   LoadBalancer   10.96.83.209   172.18.0.7    80:30562/TCP
```

한 Service가 주소 세 개를 동시에 갖고 있다. 1편에서 타입 세 가지를 나열만 했는데, 실제로는 하나를 고르는 선택지라기보다 **서로를 포함하는 레이어**에 가깝다. LoadBalancer는 NodePort(모든 노드에 열리는 30562 포트)를 포함하고, NodePort는 ClusterIP를 포함한다(기본값 기준이며, `allocateLoadBalancerNodePorts: false`로 NodePort 없는 LoadBalancer를 만들 수도 있다)[^10]. iptables에서도 NodePort로 들어온 패킷을 ClusterIP와 같은 KUBE-SVC 체인으로 보내는 규칙을 확인할 수 있다. 외부 로드밸런서가 노드의 포트로 패킷을 보내면, 그다음부터는 앞 절들에서 확인한 경로를 거친다.

<LiveDemo src="/demos/k8s-for-frontend-3/index.html?view=nesting" title="LoadBalancer는 NodePort를, NodePort는 ClusterIP를 포함한다" aspectRatio="400 / 192" maxHeight={271} />

다음으로 Gateway와 HTTPRoute를 만들고 요청이 파드에 닿는 경로를 확인했다. 앞 절과 마찬가지로 패킷 카운터를 대조했다. 우리 Service의 KUBE-SVC 체인 카운터를 세 노드에서 전부 0으로 지운 뒤, 경로별로 새 커넥션 10개씩을 보냈다.

| 유입 경로 (각 10회, 새 커넥션) | 카운터가 오른 위치                    |
| ------------------------------ | ------------------------------------- |
| Gateway(172.18.0.6) 경유       | control-plane 노드의 KUBE-SVC에 8     |
| LoadBalancer(172.18.0.7) 경유  | worker 3 + worker2 7 (LB 자신의 체인) |
| 파드에서 ClusterIP 직접        | 발신 파드가 있는 노드의 KUBE-SVC에 10 |

셋 다 kube-proxy의 규칙을 통과했다. 표의 숫자 두 개에는 설명이 필요하다. LB 행의 카운터가 원래 Service의 체인에 잡히지 않은 것은 LB가 별도 Service(k8s-fe-lab-lb)라서다. 원래 체인은 0에 머물렀고, LB의 프록시가 여러 노드의 NodePort로 보낸 결과는 LB에 해당하는 KUBE-SVC 체인에 3+7로 기록됐다. Gateway 행의 8은 커넥션 수로 읽으면 안 된다. 이 숫자는 체인 안의 규칙이 적중한 횟수를 모두 더한 값이라 한 커넥션이 두 번 세어질 수 있고, 앞단 프록시가 업스트림 커넥션을 재사용할 수도 있다. 여기서는 카운터가 0보다 큰지만 확인했다.

다만 이 결과를 일반화하기는 이르다. 이 실측은 원래 예상과 반대로 나왔다. ingress-nginx를 비롯한 많은 L7 컨트롤러는 [Service를 거치지 않고 EndpointSlice를 직접 구독해서 파드 IP로 바로 프록시하는 것](https://kubernetes.github.io/ingress-nginx/user-guide/miscellaneous/)을 기본으로 삼는다(세션 어피니티, 즉 같은 사용자를 같은 파드로 보내는 기능이나 자체 로드밸런싱 알고리즘을 쓰기 위해서다). 카운터가 증가하지 않는 결과로 이 우회를 보여줄 계획이었는데, 이 환경의 게이트웨이 데이터 플레인(envoy) 설정을 관리 API로 덤프해 보니 업스트림에 파드 IP 목록 대신 ClusterIP 하나가 들어 있었다(발췌의 cx_total, rq_total 값은 덤프를 뜬 시점의 것이라, 위 10회 실험의 숫자와는 별개다).

```text
$ kubectl exec debug -- curl -s http://172.18.0.6:10000/clusters   # 발췌
default_k8s-fe-lab_core_Service_80::10.96.35.226:80::cx_total::1
default_k8s-fe-lab_core_Service_80::10.96.35.226:80::rq_total::1
```

**외부 요청이 Service를 우회하는지는 구현에 따라 다르다.** cloud-provider-kind의 게이트웨이는 ClusterIP로 보내 kube-proxy의 규칙을 거치고, ingress-nginx나 Envoy Gateway 계열은 파드 IP로 직접 보낸다. 파드 목록의 변화를 반영할 때도 kube-proxy의 규칙 갱신을 거치는지, 컨트롤러가 직접 EndpointSlice를 구독하는지가 다르다. 운영 중인 클러스터에서도 이 경로를 확인하는 방법이 유용하다고 생각한다. 컨트롤러의 백엔드 목록을 덤프했을 때 파드 IP가 보이면 직접 연결하고, ClusterIP가 보이면 Service를 경유한다. 어떤 구현이든 배포 중 트래픽이 새 파드 목록으로 수렴하는 시점은 경로마다 다르다. 이 시점 차이는 배포 중 5xx를 다룰 [다음 편](/2026/08/k8s-for-frontend-4)에서도 다룬다.

> **단서 노트**: Service 타입은 서로를 포함하는 계층이다(LoadBalancer ⊃ NodePort ⊃ ClusterIP). L7 컨트롤러가 Service를 우회하는지는 구현에 따라 다르며, 컨트롤러의 백엔드 덤프로 확인할 수 있다.

## port-forward 터널의 정체

마지막으로 확인할 경로는 개발 장비에서 매일 쓰는 `kubectl port-forward`다. 1편에서는 API 서버를 경유하는 터널이라 실제 트래픽 경로를 하나도 통과하지 않는다고만 적었다. 이번에는 구체적으로 어느 부분을 우회하는지 실측했다.

터널에서 바이트를 전달하는 방식을 확인하려고 상세 로그를 켜고 port-forward를 실행했다.

```text
$ kubectl port-forward deploy/k8s-fe-lab 18080:3000 -v=6
... url="https://127.0.0.1:.../api/v1/namespaces/default/pods/k8s-fe-lab-...-lhlf9/portforward"
    status="101 Switching Protocols"
... negotiated protocol: portforward.k8s.io
```

API 서버로 HTTP 요청을 보내 WebSocket으로 업그레이드(101)하고, 그 연결로 포트의 바이트를 전송하는 구조다(예전에는 현재 쓰이지 않는 프로토콜인 SPDY를 썼고, [WebSocket 터널](https://kubernetes.io/blog/2024/08/20/websockets-transition/)은 v1.35에서 GA가 됐다). 로그의 URL을 보면 `deploy/이름`으로 실행했는데 실제 터널은 특정 파드 하나에 연결됐다. Service 이름으로 실행해도 마찬가지다.

```text
$ kubectl port-forward svc/k8s-fe-lab 18081:80   # 이후 10회 요청
  10 k8s-fe-lab-5cfb6b8744-lhlf9
```

10번의 요청이 전부 같은 파드로 갔다. **port-forward는 svc를 받아도 로드밸런싱하지 않고 파드 하나를 골라 고정한다.**[^11] 그래서 port-forward로 로컬에서 아무리 요청을 보내도 분배 문제는 보이지 않는다.

<LiveDemo src="/demos/k8s-for-frontend-3/index.html?view=port-forward" title="port-forward는 Service를 거치지 않고 API 서버를 통해 파드 하나에 연결된다" aspectRatio="400 / 201" maxHeight={283} />

readiness 실험으로도 이 터널이 무엇을 우회하는지 확인할 수 있다. 앞 절의 토글로 파드 하나의 readiness를 끄고 EndpointSlice에서 ready=false가 된 것을 확인한 상태에서, 세 경로로 접근해 봤다.

| 접근 경로 (같은 NotReady 파드) | 결과                                       |
| ------------------------------ | ------------------------------------------ |
| Service 경유 (새 커넥션 20회)  | 그 파드로 0회 (나머지 두 파드가 11/9 분담) |
| 파드 IP로 직접 curl            | 200 OK (프로세스는 멀쩡히 살아 있다)       |
| 같은 파드로 port-forward       | **200 OK**                                 |

Service를 통한 새 요청은 이 파드로 가지 않지만, port-forward는 명단(EndpointSlice)도 Service의 DNAT 규칙도 거치지 않고 파드에 직접 연결하므로 정상적으로 응답한다. "port-forward로는 되는데 실서비스에서 안 된다"는 상황의 전형적인 예다. 파드 안의 localhost로 들어오는 연결이라 NetworkPolicy(파드 사이의 통신을 제한하는 규칙)로도 막을 수 없다. 서비스 메시를 쓰는 클러스터라면 이 터널에 mTLS(양쪽이 서로 인증서를 확인하는 TLS)가 적용되는지 구현마다 확인해야 한다.

반대로 port-forward에서만 접속에 실패하는 경우도 있다. 이 터널의 반대쪽 끝에서는 노드의 containerd가 파드의 네트워크 네임스페이스(2편에서 본 격리 장치) 안으로 들어가 127.0.0.1의 대상 포트로 접속한다. 파드 안의 127.0.0.1로 접속하기 때문에, [2편에서 확인한 HOSTNAME 함정](/2026/08/k8s-for-frontend-2)(Next.js standalone이 파드 IP에만 바인드되는 문제)이 있으면 앞선 실험과 반대의 결과가 나온다. HOSTNAME을 고치지 않은 이미지를 일부러 배포하고 세 경로로 접근해 봤다.

| 접근 경로 (파드 IP에만 바인드된 앱) | 결과                                          |
| ----------------------------------- | --------------------------------------------- |
| Service 경유                        | 200 OK (파드 IP로 DNAT)                       |
| readiness probe                     | 통과 (kubelet도 파드 IP로 검사, Ready=True)   |
| port-forward 경유                   | **실패** (반대편의 127.0.0.1 접속이 거부된다) |

흔히 예상하는 것과 달리 실서비스는 정상인데 port-forward만 실패했다. port-forward는 실제 경로와 겹치는 구간이 없어서, 접속의 성공 여부로 프로덕션의 상태를 판단할 수 없다. 디버깅 도구로는 여전히 유용하지만 검증 도구로 쓰기는 어렵다.

> **단서 노트**: port-forward는 API 서버를 경유하는 WebSocket 터널로 파드 하나의 127.0.0.1에 직결된다. Service의 DNAT 규칙도, readiness에 따른 대상 선택도 거치지 않으므로, 그 결과로 실제 경로의 상태를 판단할 수는 없다.

## '로컬에선 됐는데'를 만났을 때

이 글에서 확인한 세 경로의 통과 단계를 한 표로 정리했다. 증상이 생긴 경로를 통해 어느 단계에 문제가 있는지 좁혀 볼 수 있다.

| 통과하는 단계        | 브라우저 (문 경유) | SSR 내부 호출 | port-forward |
| -------------------- | :----------------: | :-----------: | :----------: |
| 클러스터 DNS (ndots) |         X          |       O       |      X       |
| L7 문 (Gateway 등)   |         O          |       X       |      X       |
| ClusterIP DNAT 규칙  |    구현에 따라     |       O       |      X       |
| EndpointSlice 명단   |         O          |       O       |      X       |
| conntrack 분배 고정  |    구현에 따라     |       O       |      X       |

자주 만나는 증상과 먼저 확인할 항목은 다음과 같다.

| 증상                                     | 먼저 열어 볼 것                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------- |
| port-forward는 되는데 실서비스가 안 된다 | Service의 selector와 targetPort, 그리고 EndpointSlice의 ready 조건     |
| 파드 IP로는 되는데 ClusterIP로 안 된다   | 그 노드의 KUBE-SVC 체인 (kube-proxy 상태)                              |
| 레플리카를 늘렸는데 한 파드만 바쁘다     | 클라이언트의 keep-alive (conntrack 고정)                               |
| 내부 호출만 간헐적으로 느리다            | resolv.conf의 ndots와 표기, 커넥션이 한꺼번에 새로 열릴 때의 조회 폭증 |
| Service는 되는데 port-forward만 거부된다 | 앱의 바인드 주소 (2편의 HOSTNAME 함정)                                 |
| `get endpoints`에 경고가 뜬다            | 정상적인 경고. 조회 대상을 EndpointSlice로 바꿀 시점                   |

각 항목의 확인 방법과 실측 결과는 본문의 해당 절에 있고, 이 표는 증상에 따라 확인할 단계를 찾는 용도로 정리했다.

> **단서 노트**: 세 경로가 모두 통과하는 단계는 하나도 없다. 그래서 증상만 보고도 어느 단계를 열어 볼지 꽤 좁힐 수 있다.

## kind에서는 보이지 않는 것

이 글에서 따라간 규칙은 실제 클러스터에도 있지만, 다음은 kind에서 확인할 수 없었다.

- **실제 로드밸런서.** 여기서 쓴 LoadBalancer와 Gateway는 cloud-provider-kind가 컨테이너로 흉내 낸 것이다. 클라우드 로드밸런서의 상태 검사 주기, 대상 등록과 해제에 걸리는 시간, 노드 포트를 거치지 않고 파드를 직접 대상으로 삼는 구성은 빠져 있다.
- **실제 노드의 conntrack.** 커넥션이 파드에 고정되는 동작은 같다. 다만 conntrack 표가 가득 찰 만큼 부하를 주지 않았으므로 그때의 패킷 유실은 확인하지 못했고, 노드 세 개가 같은 가상 머신에 있어 서버 사이의 네트워크 지연도 반영되지 않았다.
- **다른 네트워크 구성.** kube-proxy가 nftables 모드이거나, Cilium처럼 kube-proxy의 역할을 대신하는 네트워크 플러그인을 쓰는 클러스터에는 이 글의 iptables 규칙이 없다. 그런 클러스터에서는 그 구현이 제공하는 도구로 같은 질문을 확인해야 한다.
- **업스트림 DNS.** 노드의 search 도메인을 물려받는 클러스터에서는 실패하는 조회까지 바깥 DNS로 나가므로, 이 글의 2ms대 지연을 그대로 적용할 수 없다.

## 정리

각 절에서 확인한 내용을 정리한다.

- **ClusterIP는 각 노드의 NAT 규칙 안에 문자열로 존재한다.** 이 IP를 가진 기계는 없고, 커널이 목적지를 파드 IP로 바꿔 쓴다. 로드밸런싱은 단계별 확률(1/3, 1/2, 나머지)로 처리했고, ICMP를 매칭하는 규칙은 0개였다.
- **분배는 커넥션을 맺을 때 한 번만 일어난다.** conntrack이 그 결정을 고정하므로, keep-alive가 기본인 Node fetch의 연속 호출 30번은 한 파드로 갔다. 커넥션을 오래 유지하는 클라이언트에서는 Service의 분배가 사실상 동작하지 않는다.
- **readiness에 실패하면 EndpointSlice의 조건이 바뀐다.** 조건이 바뀌기까지 11초 중 10.6초가 probe 감지 창이었고, 전파는 1초 미만이었다. 그 사이 826개 요청에 에러는 없었다(앱 자체는 내내 정상이었던 실험 조건에서의 이야기다). 탈락 조건은 엄격하게(3연속 실패), 복귀는 빠르게(1회 성공) 설계되어 있다.
- **이름을 어떻게 적느냐에 따라 쿼리 수가 달라진다.** ndots:5 때문에 끝에 점이 없는 정식 FQDN은 8쿼리, 단축명은 2쿼리가 나가고, 외부 도메인 조회도 8쿼리로 늘어난다. 조회는 커넥션 단위라 스파이크 때 몰린다.
- **SSR의 fetch와 브라우저의 fetch는 다른 경로를 거친다.** 이름을 해석하는 곳과 출발 지점이 다르고, 내부 호출은 이 글에서 확인한 과정(search 순회, DNAT, conntrack 고정)을 그대로 거친다.
- **외부 요청의 Service 우회 여부는 구현에 따라 다르다.** 이 실험의 게이트웨이는 ClusterIP를 경유했고, ingress-nginx 계열은 파드 직행이 기본이다. 컨트롤러의 백엔드 덤프로 판별할 수 있다.
- **port-forward는 이 중 어느 것도 거치지 않는다.** 준비되지 않은 파드에도 닿고, 파드 IP에만 바인드된 앱에는 유일하게 실패한다. 그래서 로컬에서 되고 안 되고로 프로덕션의 상태를 판단할 수는 없다.

[파드 사이징 글](/2026/08/nodejs-k8s-pod-sizing)에서 그레이스풀 셧다운을 다루며 "iptables와 로드밸런서가 수렴할 때까지"라는 표현을 썼는데, 이번 편에서는 그 수렴이 구체적으로 어떤 과정인지 확인했다. 아직 다루지 않은 것은 EndpointSlice의 세 번째 조건인 terminating, 즉 파드가 종료되면서 명단에서 빠지는 경우다. 실행 중인 파드의 ready 전환에서는 에러가 0개였지만, 종료할 때도 그러리라는 보장은 없다. 종료 신호와 명단 제거가 어떤 순서로 진행되는지, 그 사이에 발생하는 5xx는 어디서 오는지 다음 편인 [파드의 삶과 죽음 편](/2026/08/k8s-for-frontend-4)에서 재현하며 살펴보고, 설정으로 5xx를 0으로 만드는 과정까지 다룬다.

[^1]: [RFC 5737: IPv4 Address Blocks Reserved for Documentation](https://www.rfc-editor.org/rfc/rfc5737)

[^2]: [Virtual IPs and Service Proxies: iptables proxy mode](https://kubernetes.io/docs/reference/networking/virtual-ips/#proxy-mode-iptables) (Kubernetes 문서). iptables 모드는 기본으로 백엔드 파드를 무작위로 고른다.

[^3]: [iptables(8)](https://man7.org/linux/man-pages/man8/iptables.8.html). `nat` 테이블은 새 커넥션을 만드는 패킷이 들어올 때 참조된다.

[^4]: [Node.js: fetch](https://nodejs.org/docs/latest-v24.x/api/globals.html#fetch). Node의 fetch는 undici를 바탕으로 구현돼 있다.

[^5]: [EndpointSlices: Conditions](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/#conditions) (Kubernetes 문서). 세 조건의 뜻과 서로의 관계가 정리돼 있다.

[^6]: [Liveness, Readiness, and Startup Probes: Configuration fields](https://kubernetes.io/docs/concepts/workloads/pods/probes/#configure-probes) (Kubernetes 문서). 두 값의 기본값과, successThreshold가 liveness와 startup에서는 1이어야 한다는 조건이 적혀 있다.

[^7]: [resolv.conf(5)](https://man7.org/linux/man-pages/man5/resolv.conf.5.html)의 `ndots`와 `search` 항목. 파드의 기본값은 [DNS for Services and Pods](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)에 있다.

[^8]: [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/) (Kubernetes 문서). Ingress API는 더 개발하지 않지만 제거할 계획도 없다고 적혀 있다.

[^9]: [kubernetes-sigs/cloud-provider-kind](https://github.com/kubernetes-sigs/cloud-provider-kind)

[^10]: [Service: Disabling load balancer NodePort allocation](https://kubernetes.io/docs/concepts/services-networking/service/#load-balancer-nodeport-allocation) (Kubernetes 문서). 기본값은 `true`이고, 파드로 바로 보내는 로드밸런서에서만 끄라고 안내한다.

[^11]: [kubectl port-forward](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_port-forward/) (Kubernetes 문서). 조건에 맞는 파드가 여럿이면 하나가 자동으로 선택되고, 그 파드가 종료되면 세션도 끝난다.
