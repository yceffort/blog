---
title: '프론트엔드 개발자를 위한 <em>쿠버네티스 개념 지도</em>: 파드에서 오토스케일러까지'
tags:
  - kubernetes
  - devops
published: true
date: 2026-08-05 20:00:00
updated: 2026-12-16 16:23:27
description: 'SSR을 운영하는 프론트엔드 개발자를 위해 클러스터 구성, 배포, 파드의 상태와 자원, 트래픽 경로, 오토스케일링 순서로 정리한 쿠버네티스 핵심 개념'
series: '프론트엔드 개발자가 알아야 할 쿠버네티스'
seriesOrder: 1
art:
  undraw: map
  layout: field
  hue: blue
  tone: light
  hero: '파드에서 오토스케일러까지'
---

## Table of Contents

## 프론트엔드 개발자와 쿠버네티스

Next.js든 Remix든, SSR이나 BFF(Backend For Frontend, 프론트엔드 팀이 직접 관리하는 API 중간 서버)를 운영하는 순간 프론트엔드 개발자도 쿠버네티스 사용자가 된다. 배포 파이프라인에서 파드를 교체하고, 모니터링 알림에 OOMKilled 같은 단어가 찍히고, 인프라 조직과의 대화에 requests와 readiness가 오간다. 그런데 이 용어들을 체계적으로 배울 기회는 의외로 드물다. 대부분 필요할 때마다 하나씩 검색해 익히지만, 용어들이 서로 어떻게 연결되는지는 흐릿한 채로 남기 쉽다.

이 글에서는 그동안 따로 익혔던 용어와 개념을 함께 정리했다. 사전처럼 나열하는 대신 실무에서 만나는 흐름 순서로 묶었다. 서버 한 대에 직접 배포하던 방식이 무엇으로 바뀌는지 먼저 정리하고, 클러스터의 전체 구조, 배포를 이루는 것들, 파드의 상태와 자원, 트래픽 경로, 오토스케일링 순으로 다룬다. 뒤쪽에는 헷갈리기 쉬운 개념 쌍들과, 시리즈를 읽다가 언제든 다시 찾아볼 수 있는 용어 인덱스를 표로 모아 두었다.

이 글은 "프론트엔드 개발자가 알아야 할 쿠버네티스" 시리즈의 첫 편이기도 하다. 여기서는 용어와 구조를 정리하고, 실제 측정은 다음 편들에서 한다. 컨테이너와 파드의 실체를 확인하는 [2편](/2026/08/k8s-for-frontend-2), 트래픽 경로를 따라가는 [3편](/2026/08/k8s-for-frontend-3), 파드의 삶과 죽음을 다루는 [4편](/2026/08/k8s-for-frontend-4), 오토스케일링을 실측하는 [5편](/2026/08/k8s-for-frontend-5)으로 이어진다. 이미 공개된 [Node.js 파드 사이징 글](/2026/08/nodejs-k8s-pod-sizing)은 시리즈를 마무리하는 심화 글이다.

> 이 글의 쿠버네티스 관련 서술은 Kubernetes v1.36 기준이다. 개념 정리가 목적이라 버전을 타는 세부 동작은 최소화했다.

## 서버 한 대에 배포하던 방식과 무엇이 다른가

쿠버네티스 없이 Next.js 앱을 배포한다면 보통 서버 한 대에 pm2와 nginx를 둔다. 쿠버네티스의 개념은 대부분 그때 손으로 하던 일에 하나씩 대응한다.

| 서버 한 대에서 하던 일                               | 쿠버네티스에서 하는 일                                                                                               |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 서버에 접속해 코드를 받고 `npm run build`를 실행한다 | CI가 **이미지**를 만들어 저장소에 올린다                                                                             |
| `pm2 start`로 프로세스를 띄운다                      | **Deployment**에 이미지와 개수를 적어 제출하면 **파드**가 뜬다                                                       |
| 죽은 프로세스를 pm2가 다시 띄운다                    | 컨테이너가 죽거나 생존 검사(liveness)에 실패하면 kubelet이 다시 띄우고, 파드가 사라지면 ReplicaSet이 새로 만든다     |
| `pm2 reload`로 프로세스를 차례로 교체한다            | Deployment가 파드를 몇 개씩 새 버전으로 교체한다                                                                     |
| nginx의 `upstream`에 서버 주소를 적는다              | **Service**가 준비된 파드의 주소 목록을 알아서 갱신한다                                                              |
| nginx의 `server_name`과 `location`으로 요청을 나눈다 | Ingress나 Gateway에 도메인과 경로 규칙을 적는다                                                                      |
| 트래픽이 늘면 서버를 더 만들고 `upstream`에 추가한다 | **HPA**가 파드 수를 늘리고(서버가 모자라면 노드 오토스케일러가 서버를 늘린다), 새 파드는 Service에 자동으로 연결된다 |
| 서버에 `.env` 파일을 올려 둔다                       | ConfigMap과 Secret에 적어 파드에 넣어 준다                                                                           |
| `pm2 logs`로 로그를 본다                             | `kubectl logs`로 본다                                                                                                |

서버에 접속해 명령을 하나씩 실행하는 대신, 원하는 상태를 문서로 적어 제출하면 쿠버네티스가 그 상태를 계속 유지한다. 그래서 새벽에 서버가 죽어도 누군가 접속해 프로세스를 다시 띄울 필요가 없다.

## 다섯 단어로 줄이면

위 표에서 굵게 적은 다섯 단어만 알아도 이 시리즈의 큰 줄기는 따라올 수 있다.

- **이미지**: 앱과 실행에 필요한 파일을 모두 담은 묶음이다.
- **파드**: 이미지를 실행한 것(컨테이너)을 하나 이상 묶은 단위다. Next.js 서버 하나가 보통 파드 하나다.
- **Deployment**: 어떤 이미지로 파드를 몇 개 유지할지 적은 선언이다. 파드가 죽으면 이 개수에 맞춰 새로 만들어진다.
- **Service**: 파드들 앞에 있는 고정 주소다. 파드가 바뀌어도 주소는 그대로이고, 요청은 준비된 파드 중 하나로 간다.
- **HPA**: 부하를 보고 Deployment의 파드 개수를 바꾸는 오토스케일러다.

<LiveDemo src="/demos/k8s-for-frontend-1/index.html?view=five" title="다섯 단어의 관계: 이미지로 파드를 띄우고, Deployment가 개수를 유지하고, HPA가 그 개수를 바꾸고, Service가 요청을 나눠 준다" aspectRatio="400 / 214" maxHeight={300} />

## 클러스터의 전체 구조

쿠버네티스 클러스터는 크게 두 부분으로 나뉜다. 결정을 내리는 **컨트롤 플레인**(control plane)과, 앱이 실제로 올라가는 **노드**(Node)들이다. 관리 회사에 비유하면 본사와 각 동에 해당한다.

노드는 그냥 서버다. AWS라면 EC2 인스턴스 하나가 노드 하나다. 앱은 **파드**(Pod)라는 단위로 이 노드들에 나뉘어 올라간다. 파드가 정확히 무엇인지는 다음 절에서 다루고, 여기서는 "실행 중인 앱 사본 하나" 정도로 설명할 수 있다.

컨트롤 플레인에서 알아둘 구성 요소는 세 가지다.

- **API 서버**: 클러스터의 유일한 관문이다. 뒤에 나올 `kubectl`이나 배포 파이프라인은 물론이고, 쿠버네티스의 내부 구성 요소들도 API 서버를 통해 클러스터의 상태를 읽고 바꾼다. 클러스터에 무언가를 시키는 방법은 이 API에 요청을 보내는 것 하나뿐이다.[^1]
- **etcd**: 클러스터의 모든 상태(어떤 앱이 몇 개, 어디에, 어떤 설정으로 떠 있어야 하는지)를 기록하는 데이터베이스다. 직접 만질 일은 거의 없지만, 클러스터에서 신뢰하는 상태는 이곳에 기록된 것뿐이다. 이를 기준으로 보면 쿠버네티스의 여러 동작을 이해하기 쉽다.
- **스케줄러(scheduler)**: 아직 노드가 정해지지 않은 새 파드를 배치한다. 각 노드에 남은 예약량을 따져 어느 노드에 둘지 정한다.

노드에서는 두 가지를 알아두면 된다.

- **kubelet**: 각 노드에 상주하는 에이전트다. "이 노드에 배정된 파드 목록"을 API 서버에서 받아, 컨테이너 런타임(containerd 등)으로 실제 프로세스를 띄운다. 파드의 건강 검사(뒤에 나올 probe)도 kubelet이 수행한다.
- **kube-proxy**: 트래픽이 파드에 도달하도록 각 노드의 네트워크 규칙을 관리한다. 트래픽 절에서 자세히 다룬다.

마지막으로 **kubectl**은 개발자가 API 서버에 요청을 보낼 때 쓰는 공식 CLI다. `kubectl get pods`는 기록된 파드 목록을 읽는 GET 요청이고, `kubectl apply`는 원하는 상태를 제출하는 요청이다. kubectl을 HTTP 클라이언트의 한 종류로 이해하면 쿠버네티스의 여러 동작도 이해하기 쉽다.

컨트롤 플레인과 노드의 관계를 한 장에 담은 그림이다.

<LiveDemo src="/demos/k8s-for-frontend-1/index.html?view=cluster" title="컨트롤 플레인이 결정하고, 각 노드의 kubelet이 그 결정대로 파드를 띄운다" aspectRatio="400 / 239" maxHeight={331} />

컨트롤 플레인이 etcd에 기록된 상태를 근거로 결정하면, 각 노드의 kubelet이 그 결정을 실행한다.

## 배포를 이루는 것들: 이미지, Deployment, 파드

머지 버튼을 누르고 몇 분 뒤 서비스에 반영되기까지는 이미지, Deployment, 파드를 거친다.

CI에서는 코드를 **이미지**(image)로 만든다. 이미지는 앱과 그 실행에 필요한 파일 전체(Node.js 런타임, node_modules, 빌드 산출물)를 담은 스냅샷이고, 완성되면 **레지스트리**(registry, 이미지 저장소. ECR이나 Docker Hub 같은 것)에 올라간다. 노드는 파드를 띄울 때 이 레지스트리에서 이미지를 내려받는다(pull). 이미지가 왜 생각보다 훨씬 크고 그 크기가 배포 속도에 어떻게 영향을 주는지는 [2편](/2026/08/k8s-for-frontend-2)에서 직접 측정한다.

<LiveDemo src="/demos/k8s-for-frontend-1/index.html?view=deploy" title="머지한 코드가 요청을 받는 파드가 되기까지의 순서" aspectRatio="400 / 245" maxHeight={338} />

배포할 때 실제로 작성하고 수정하는 것은 이미지가 아니라 **매니페스트**(manifest)라는 YAML 문서다. 그 중심에 **Deployment**가 있다. Deployment는 "이 이미지를 파드 몇 개로 유지하라"는 **선언**이다. 쿠버네티스는 이처럼 원하는 상태를 선언하는 방식을 기본으로 한다. "파드를 띄워라"라고 명령하는 대신 "파드 3개가 떠 있는 상태를 원한다"라고 적어 둔다. 그러면 컨트롤러라는 자동화 장치들이 현재 상태를 선언한 상태에 맞춰 계속 조정한다. 파드 하나가 죽으면 컨트롤러가 이 차이를 메우기 위해 별도 명령 없이 새로 만든다.[^2]

Deployment와 파드 사이에는 **ReplicaSet**이라는 중간 관리자가 하나 더 있다. 평소에는 존재를 몰라도 되지만, `kubectl get pods`에서 파드 이름이 `my-app-6c8fb44888-wvx2x`처럼 생긴 것도 이 구조 때문이다. `my-app`(Deployment) 뒤의 해시가 ReplicaSet, 마지막 다섯 글자가 파드 고유 접미사다.

| 계층       | 역할                                           | 우리가 만지는가            |
| ---------- | ---------------------------------------------- | -------------------------- |
| Deployment | "이 앱을 N개 유지, 새 버전은 이렇게 교체" 선언 | 직접 작성한다              |
| ReplicaSet | 특정 버전의 파드 개수를 유지하는 중간 관리자   | 자동 생성, 만질 일 없음    |
| Pod        | 실행의 최소 단위. 소모품                       | 직접 만들지 않는 것이 원칙 |

파드는 소모품이다. 파드는 죽고, 대체되고, 다른 노드로 옮겨 다시 만들어지며, 이름도 그때마다 바뀐다. 그래서 특정 파드에 의존하는 설계(파드 로컬 파일에 상태 저장, 특정 파드 IP 하드코딩)는 이런 구조에 맞지 않는다. 우리가 관리하는 것은 Deployment라는 선언이고, 파드는 그 선언이 만들어 낸 결과물이다.

새 버전은 이 구조에서 **롤링 업데이트**(rolling update)로 배포한다. Deployment가 새 이미지로 새 ReplicaSet을 만들고, 새 파드를 늘리고 옛 파드를 줄이면서 점진적으로 교체한다. 한 번에 몇 개를 더 띄우고 몇 개까지 비워도 되는지는 `maxSurge`와 `maxUnavailable`로 정한다. 새 파드를 하나 더 띄우고, 준비가 확인되면 옛 파드를 하나 줄이는 설정이 대표적이다. "준비가 확인되면"의 판정 기준이 다음 절의 readiness다. 교체 도중 요청이 유실되지 않으려면 어떤 조건이 필요한지는 [파드의 삶과 죽음 편](/2026/08/k8s-for-frontend-4)에서 실측으로 다룬다.

교체 중에는 Deployment 하나 아래에 두 ReplicaSet이 있고, 새 버전의 파드가 늘어나는 동안 이전 버전의 파드는 줄어든다.

<LiveDemo src="/demos/k8s-for-frontend-1/index.html?view=rollout" title="롤링 업데이트의 예: 파드 세 개를 하나씩 새 버전으로 바꾼다" aspectRatio="400 / 196" maxHeight={276} />

이전 ReplicaSet이 남아 있어 배포를 되돌리는 일도 단순하다. `kubectl rollout undo`로 **롤백**하면 새로 빌드할 필요 없이 이전 버전의 파드를 다시 늘린다. 남겨 두는 개수는 Deployment의 `revisionHistoryLimit`(기본 10개)으로 정하는데, 이 값을 0으로 두면 되돌아갈 버전이 남지 않는다.[^3] 배포 진행 상황을 확인하는 `kubectl rollout status`를 비롯해 rollout이라는 단어가 붙은 명령은 모두 Deployment의 버전 교체를 다룬다.

배포에서는 **레이블**(label)과 **셀렉터**(selector)도 자주 쓴다. 쿠버네티스에서 "이 Deployment의 파드들", "이 서비스가 트래픽을 보낼 파드들" 같은 대상은 파드에 붙은 레이블(`app: my-app` 같은 키-값)을 셀렉터로 골라 정한다(누가 만든 파드인지는 이와 별개로 파드의 `ownerReferences`에 기록된다). 특히 Service는 파드를 이름으로 지정하지 않고 레이블로만 고르기 때문에, 트래픽이 엉뚱한 파드로 가는 문제를 만나면 대개 이 레이블-셀렉터 매칭부터 확인하게 된다.

실무에서는 이 YAML들을 손으로 직접 관리하기보다 도구를 거치는 경우가 많다. **Helm**은 매니페스트를 템플릿과 값 파일로 나눠 패키지("차트")로 만드는 도구이고, **Kustomize**는 공통 매니페스트에 환경별 차이(dev/prod)를 덧대는 방식이다. 어느 도구를 쓰든 최종적으로 API 서버에 제출되는 것은 같은 YAML이라서, 도구가 낯설어도 크게 헤맬 일은 없다.

## 매니페스트의 기본 문법

Deployment의 YAML을 포함해 쿠버네티스의 오브젝트는 대부분 같은 기본 구조를 따른다. 이 구조 하나만 익히면 처음 보는 매니페스트도 읽기 쉽다.

- **apiVersion**: 이 오브젝트가 속한 API 그룹과 버전. Deployment는 `apps/v1`, Pod나 Service처럼 초기부터 있던 것들은 그냥 `v1`이다.
- **kind**: 오브젝트의 종류. `Deployment`, `Service`, `ConfigMap` 등.
- **metadata**: 이름, Namespace, 레이블 같은 신원 정보.
- **spec**: 원하는 상태의 본문. 오브젝트 종류마다 내용이 다르고, 우리가 작성하는 내용의 대부분이 여기 들어간다. ConfigMap과 Secret처럼 `spec` 대신 `data`에 내용을 적는 종류도 있다.

우리가 직접 쓰는 것은 대개 이 네 가지다(조회하면 보이는 `status` 필드는 시스템이 채우는 현재 상태라 직접 쓰지 않는다). 아래는 최소한의 Deployment와 Service에 주석을 붙인 예제다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: my-app
spec:
  replicas: 3 # 이 파드를 3개 유지하라
  selector:
    matchLabels:
      app: my-app # 아래 template의 레이블과 일치해야 한다
  template: # 여기부터가 파드의 설계도
    metadata:
      labels:
        app: my-app # 파드마다 붙는 레이블
    spec:
      containers:
        - name: app
          image: my-registry/my-app:1.2.3
          ports:
            - containerPort: 3000
          resources: # 자원 계약. 다음 절에서 설명한다
            requests: {cpu: '500m', memory: '256Mi'}
            limits: {cpu: '1', memory: '512Mi'}
          readinessProbe: # 트래픽을 받아도 되는지 검사. 역시 다음 절에서
            httpGet: {path: /api/health, port: 3000}
---
apiVersion: v1
kind: Service
metadata:
  name: my-app
spec:
  selector:
    app: my-app # 이 레이블이 붙은 파드들에게 트래픽을 보낸다
  ports:
    - port: 80
      targetPort: 3000
```

첫째, `app: my-app`이라는 레이블은 세 군데(Deployment의 selector, 파드 template, Service의 selector)에 나온다. 앞 절에서 설명한 레이블-셀렉터 매칭이다. Deployment의 selector와 template의 레이블이 어긋나면 API 서버가 제출을 거부하고, Service의 selector가 어긋나면 파드는 뜨는데 트래픽이 안 가는 상태가 된다. 둘째, `template` 아래는 통째로 파드의 설계도라서, spec이 두 번 나온다(Deployment의 spec 안에 파드의 spec). 처음 볼 때 가장 헷갈리는 중첩인데, "바깥은 Deployment의 원하는 상태, 안쪽은 파드 하나의 모양"으로 읽으면 된다. 셋째, `---`는 한 파일에 여러 문서를 잇는 YAML 문법이다. 이 문법으로 관련 오브젝트를 한 파일에 두고 `kubectl apply -f` 한 번으로 제출하는 경우가 많다.

단위 표기도 자주 헷갈린다. CPU의 `500m`은 밀리코어, 즉 0.5코어다(`cpu: '1'`이 1코어). 메모리의 `Mi`는 2의 거듭제곱 기반(1Mi = 1,048,576바이트)이고 `M`(1M = 1,000,000바이트)과 다른 단위인데, 관례적으로 쿠버네티스에서는 `Mi`/`Gi`를 쓴다. YAML에서는 따옴표 없는 값의 타입을 자동으로 해석한다. Helm 값 파일에 이미지 태그를 `tag: 1.20`으로 적으면 문자열이 아니라 숫자 1.2가 되는 식이다. 그래서 `cpu: '500m'`처럼 문자열이어야 하는 수량 값에는 따옴표를 붙이는 편이 안전하다. 다만 모든 값에 따옴표를 붙일 수는 없다. `replicas: '3'`처럼 정수 필드에 문자열을 주면 API 서버가 타입 오류로 거부한다.

필드 이름이 기억나지 않을 때는 문서를 뒤지는 것보다 `kubectl explain`이 빠르다. `kubectl explain deployment.spec.template.spec.containers`처럼 경로를 점으로 이어가며 각 필드의 설명과 타입을 터미널에서 바로 볼 수 있다.

## 파드의 상태와 자원: probe, requests, limits

파드가 떠 있는 동안의 건강과 자원에 관한 용어는 모니터링 알림이나 장애를 논의할 때 가장 자주 나온다.

먼저 파드의 건강을 판정하는 **probe** 3종이 있다. 전부 kubelet이 주기적으로 실행하는 검사다.

| probe     | 질문                         | 실패하면                               |
| --------- | ---------------------------- | -------------------------------------- |
| startup   | 시작을 마쳤는가?             | (시작 유예를 넘기면) 컨테이너 재시작   |
| readiness | 지금 트래픽을 받아도 되는가? | 트래픽 대상에서 제외 (죽이지는 않는다) |
| liveness  | 살아는 있는가?               | 컨테이너 재시작                        |

"배포는 나갔는데 readiness가 안 떠서 트래픽이 이전 버전으로 가고 있다"면 새 파드가 readiness 검사를 통과하지 못해 트래픽 대상이 되지 못한 상태다. 롤링 업데이트가 그 지점에서 멈춰 있으니 요청은 계속 옛 파드들로 간다. 실무에서는 readiness와 liveness를 자주 혼동한다. liveness에 실패하면 컨테이너를 종료하고 재시작하므로, 외부 의존성(DB, 다운스트림 API)의 상태를 liveness에 엮으면 의존성 장애가 전체 파드의 연쇄 재시작으로 번진다.[^4] 이 사고를 재현하는 과정은 [파드의 삶과 죽음 편](/2026/08/k8s-for-frontend-4)에서 다룬다.

파드 명세에는 CPU와 메모리마다 **requests**와 **limits**라는 두 값을 적어 자원 계약을 정한다.

- **requests**: 예약량이다. 스케줄러가 이 파드를 어느 노드에 둘 수 있는지 계산할 때 쓴다. 실행 중에도 CPU가 모자랄 때 나눠 쓰는 비율과, 뒤에 나올 HPA의 사용률 계산에 쓰인다. 실제로 얼마나 쓰는지와는 별개의 값이다.
- **limits**: 상한이다. 실제 사용량이 이 값을 넘었을 때의 동작은 자원마다 다르다. CPU를 초과하면 느려지고(스로틀), 메모리를 초과하면 프로세스가 종료된다(OOMKill).[^5]

메모리 limit을 넘겨 죽은 컨테이너에는 **OOMKilled**(Out Of Memory)가 기록된다. `kubectl describe pod`에서 종료 코드 **137**과 함께 보이는데, 137은 SIGKILL로 종료됐다는 관례적 코드다(128 + 신호 번호 9).[^6] 노드 전체의 메모리가 모자라 죽은 경우에도 OOMKilled가 나올 수 있고, 종료 유예 시간이 지나 강제 종료된 경우에도 137이 나오므로, 숫자만 보지 말고 Reason을 함께 확인해야 한다. 이 경우 종료 이유는 앱 로그에 남지 않는다. 커널이 프로세스 밖에서 즉시 종료시키기 때문에, JS 스택 트레이스에도 나오지 않는다. 죽기 전까지 앱이 남긴 로그는 사라지지 않으므로, 무엇을 하던 중이었는지는 뒤에 나올 `kubectl logs --previous`로 확인한다. requests와 limits를 실측에 따라 정하는 방법은 [사이징 글](/2026/08/nodejs-k8s-pod-sizing)에서 자세히 다루고, 여기서는 예약과 상한의 구분까지만 다룬다.

`kubectl get pods`의 STATUS 열에서 자주 만나는 이상 상태도 몇 가지 정리해 둔다.

- **Pending**: 파드가 만들어졌지만 아직 컨테이너를 시작하지 못한 상태. requests를 수용할 수 있는 노드가 없어 배치되지 못한 경우가 대표적이다. 배치된 뒤 이미지를 받는 동안도 여기에 속하는데, 이때 STATUS 열에는 대개 `ContainerCreating`이 찍힌다.
- **ImagePullBackOff**: 이미지를 레지스트리에서 내려받지 못해 재시도 간격을 늘리는 상태다. 이미지 태그 오타, 레지스트리 인증 실패, 존재하지 않는 태그가 흔한 원인이다.
- **CrashLoopBackOff**: 파드가 뜨자마자 죽기를 반복해, kubelet이 재시작 간격을 지수적으로 늘린 상태다(10초에서 시작해 최대 5분까지)[^7]. 종료 원인이 해결되지 않아 재시작을 반복하고 있다.
- **Evicted**: 노드의 자원 압박(주로 메모리, 디스크) 때문에 kubelet이 파드를 축출한 상태. 앞의 상태들과 달리 파드 자체의 문제가 아니라 노드 사정일 수 있다.

쿠버네티스가 파드를 내릴 때는 먼저 **SIGTERM** 신호를 보내 정리할 시간을 주고, **terminationGracePeriodSeconds**(기본 30초)가 지나도 끝나지 않으면 SIGKILL로 강제 종료한다.[^8] 신호를 보내기 전에 실행하는 `preStop` 훅을 설정했다면 그 시간도 이 30초에 포함된다. 앱이 SIGTERM을 받아 처리 중이던 요청을 마저 끝내고 내려가는 것을 **그레이스풀 셧다운**(graceful shutdown)이라고 한다. Node.js 앱에서는 PID 1 문제처럼 이 신호가 의외로 잘 전달되지 않는 경우가 있다. 이런 문제는 [삶과 죽음 편](/2026/08/k8s-for-frontend-4)에서 다룬다.

## 트래픽의 경로: Service, Ingress, DNS

모든 파드는 클러스터 내부에서 유효한 자기 IP를 받는다. 그런데 앞에서 본 것처럼 파드는 소모품이라 종료되고 다시 만들어지며, 그때마다 IP가 바뀐다. 클라이언트가 바뀌는 IP를 계속 확인할 수는 없으니, 파드들 앞에 고정된 접속 지점이 필요하다. **Service**가 이 접속 지점을 제공한다.

Service는 레이블 셀렉터로 파드들을 묶고, 그 앞에 **ClusterIP**라는 고정된 가상 IP를 둔다. 클라이언트는 ClusterIP(또는 그 DNS 이름)로 요청을 보내고, 요청은 뒤의 건강한 파드 중 하나로 분배된다. 여기서 "건강한"의 판정 기준이 앞 절의 readiness다. Service의 대상 목록(**Endpoints**)에는 파드마다 준비 여부가 함께 기록되고, 새 연결은 준비된 파드로만 간다.

ClusterIP는 이름 그대로 클러스터 안에서만 통하는 주소다. 이 시리즈에서 쓰는 기본 설정(iptables 모드)에서는 어떤 기계나 프로세스에도 붙어 있지 않고, 네트워크 규칙으로만 존재하는 가상 주소다[^9](그래서 ping에도 응답하지 않아야 한다). 이 주소가 실제로 어떻게 동작하는지 확인하는 것이 [트래픽 편](/2026/08/k8s-for-frontend-3)의 주요 실측 내용이다. Service 타입은 쓰임에 따라 몇 가지로 나뉜다. 클러스터 내부 전용인 ClusterIP가 기본값이고, 노드의 포트를 여는 NodePort, 클라우드 로드밸런서를 붙이는 LoadBalancer가 있다.

외부의 HTTP 트래픽은 **Ingress**(또는 최근의 Gateway API)로 들어온다. Ingress는 "이 도메인의 이 경로로 온 요청은 이 Service로"라는 L7 라우팅 규칙이고, 이 규칙을 읽어 프록시(nginx 등)나 로드밸런서(ALB 등)를 설정하는 프로그램을 Ingress 컨트롤러라고 부른다. 요청을 실제로 처리하는 것은 그 프록시나 로드밸런서다. 브라우저에서 출발한 요청의 전형적인 경로는 CDN → 로드밸런서 → Ingress → Service → 파드로 요약된다(엄밀히는 많은 Ingress 컨트롤러가 Service를 거치지 않고 Endpoints의 파드 IP로 직접 보내는데, 그 우회는 [트래픽 편](/2026/08/k8s-for-frontend-3)에서 확인한다).

프론트엔드 서비스라면 이 경로를 타는 트래픽과 타지 않는 트래픽을 구분해 둘 필요가 있다. JS 번들, 이미지 같은 **정적 자산은 대개 CDN에서 끝난다.** 클러스터의 파드까지 오는 것은 주로 HTML을 만들어야 하는 SSR 요청과 API 호출이다. 그래서 "트래픽이 늘었다"는 말도 두 갈래로 나뉜다. CDN 히트가 늘어난 것은 파드와 무관하고, 파드의 부하로 이어지는 것은 CDN에서 끝나지 않은 요청이다. 동적 요청이 대부분이지만, 파드가 정적 파일의 원본 서버라면 CDN 캐시에 없는 정적 요청도 여기에 들어간다. 뒤에서 다룰 오토스케일링에서도 이 구분에 따라 확인할 수치가 달라진다.

클러스터 안에서의 호출은 경로가 다르다. BFF가 내부 API 서버를 부를 때는 Ingress로 나갔다 돌아올 필요 없이, **클러스터 내부 DNS**(CoreDNS)가 만들어 주는 이름으로 Service에 직접 붙는다. `http://api-service`나 `http://api-service.namespace.svc.cluster.local` 같은 주소를 쓴다.[^10] 같은 클러스터 안에서는 이 경로가 더 짧고 빨라서 Ingress 대신 내부 DNS로 연결하도록 권장한다.

아래 그림은 두 경로를 함께 나타낸 것이다. CDN에 캐시된 정적 자산은 거기서 끝나고, 나머지 요청이 파드까지 오며, 클러스터 안의 내부 호출은 Ingress를 거치지 않는다.

<LiveDemo src="/demos/k8s-for-frontend-1/index.html?view=request" title="브라우저의 요청이 파드에 닿는 길과, 클러스터 안의 BFF가 내부 DNS로 바로 가는 길" aspectRatio="400 / 245" maxHeight={338} />

앞서 나온 `namespace`는 이름이 겹쳐 혼동하기 쉽다. 쿠버네티스의 **Namespace**는 클러스터 안을 팀이나 환경 단위로 나누는 논리적 칸막이다(`production`, `staging` 같은). 반면 2편에서 다루는 리눅스 커널의 **namespace**는 컨테이너를 만드는 격리 장치로, 이름만 같을 뿐 완전히 다른 개념이다. 쿠버네티스 오브젝트 문맥에서는 칸막이를, 컨테이너 내부 문맥에서는 격리 장치를 가리킨다.

개발 장비에서 쓰는 `kubectl port-forward`는 이 경로 전체를 우회해 로컬 머신과 파드 사이에 터널을 만드는 디버깅 도구다. 정확히는 API 서버를 경유하는 터널이라, 내 장비가 파드 네트워크에 직접 닿을 수 없어도 동작한다. 편리하지만 실제 트래픽 경로(Ingress, Service)를 하나도 통과하지 않는다. 그래서 port-forward로는 되는데 실서비스에서는 안 된다면, 우회한 경로 어딘가에 문제가 있다고 추측할 수 있다.

## 스케일링: HPA와 노드 오토스케일러

트래픽에 따라 파드 개수를 조절하는 자동화가 **HPA**(Horizontal Pod Autoscaler)다. Horizontal은 파드 하나를 키우는 대신 개수를 늘리는 방식이고, Pod는 노드가 아닌 파드 단위를 가리킨다. 메트릭을 보고 자동으로 조절하므로 Autoscaler라고 부른다.

HPA는 메트릭(대표적으로 CPU 사용률)을 주기적으로 보고, 목표치를 유지하는 데 필요한 파드 수를 계산해 Deployment의 replicas를 조정한다. 이때 "CPU 사용률 70%"의 분모가 앞서 설명한 **requests**다.[^11] 예약량 대비 실사용 비율로 계산하므로, requests가 현실과 동떨어져 있으면 오토스케일링 판단도 함께 어긋난다. 새 파드는 스케줄러를 거쳐 노드에 배치되고, 이미지를 받고, readiness를 통과해야 트래픽을 받는다. 그래서 스케일 아웃이 자동으로 이뤄져도 트래픽을 받기까지는 시간이 걸린다. 그 지연이 실제로 어떤 구간들로 이루어져 있는지는 [오토스케일링 편](/2026/08/k8s-for-frontend-5)에서 측정했다.

파드가 늘다 보면 노드가 모자라는 순간이 온다. 노드를 늘리고 줄이는 일은 HPA와 별개인 **노드 오토스케일러**(Cluster Autoscaler, 혹은 AWS 계열에서 주로 쓰는 Karpenter)가 맡는다. 파드 스케일링과 노드 스케일링에 쓰는 도구를 구분하면 비용을 따질 때 특히 도움이 된다. 클라우드 청구서는 파드가 아니라 노드(EC2) 단위로 나오고, 노드 수는 결국 파드들의 requests 합에 따라 결정되기 때문이다. requests와 비용의 관계는 [사이징 글](/2026/08/nodejs-k8s-pod-sizing)의 비용 절에서 자세히 다뤘다.

파드가 어느 노드에서 몇 개로 떠도 같은 설정과 비밀값을 받아야 한다. 그래서 설정은 이미지에 포함하지 않고 **ConfigMap**(일반 설정)과 **Secret**(비밀값)이라는 오브젝트로 분리해 환경변수나 파일로 주입하는 것이 관례다. 앱의 환경변수는 대개 이 두 오브젝트에서 온다.

프론트엔드 개발자가 특히 자주 혼동하는 것이 **빌드 타임 환경변수와 런타임 환경변수의 구분**이다. Next.js의 `NEXT_PUBLIC_*` 변수는 빌드 시점에 값이 번들 JavaScript 안에 문자열로 들어간다.[^12] 이미지가 만들어질 때 이미 결정되는 값이라, 파드에 ConfigMap으로 다른 값을 주입해도 클라이언트 번들에는 반영되지 않는다. "dev 이미지를 prod에 올렸더니 API 주소가 dev를 가리킨다" 같은 사고가 여기서 생긴다. ConfigMap/Secret으로 바꿀 수 있는 것은 서버 코드가 `process.env`로 **실행 중에** 읽는 값뿐이다. 환경마다 다른 값을 브라우저에서 써야 한다면, 서버가 실행 중에 읽어 HTML이나 API 응답으로 내려 주는 방법이 있다.

## 로그와 메트릭은 어디로 가는가

파드가 여러 노드에 흩어져 계속 교체되므로, 로그를 확인하는 방식도 달라진다.

**앱은 로그를 파일 대신 stdout/stderr로 쓴다.** 컨테이너 런타임이 그 출력을 노드에 받아 두고, `kubectl logs`가 그것을 읽어온다. 파드가 여럿이면 노드마다 실행되는 수집 에이전트(Fluent Bit 등. 노드당 하나씩 배치하는 방식이 다음 절에 나올 DaemonSet이다)가 모든 파드의 stdout을 모아 중앙 저장소(Elasticsearch, Loki, CloudWatch 등)로 보내는 구성이 일반적이다. 앱에서는 로그 파일을 만들고 회전시킬 필요 없이 stdout에 쓰기만 하면 된다. 나머지는 앱 밖에서 처리한다.

조사할 때 유용한 옵션이 `kubectl logs --previous`다.[^13] `kubectl logs`는 현재 실행 중인 컨테이너의 로그를 보여주므로, 파드가 재시작된 직후에 보면 새 컨테이너의 로그만 보인다. 죽기 직전 무슨 일이 있었는지는 `--previous`로 **직전 컨테이너**의 로그를 열어야 보인다. OOMKilled라면 종료 이유는 이 로그에 없고 `kubectl describe pod`에서 확인해야 한다. 다만 종료 직전까지 무엇을 하고 있었는지는 로그에서 단서를 얻을 수 있다.

메트릭 도구는 두 개만 정리한다. **Prometheus**는 파드와 노드의 메트릭(CPU, 메모리, 요청 수 등)을 주기적으로 수집해 쌓는 시계열 저장소이고, **Grafana**는 그것을 그래프로 보여주는 대시보드다. 팀에서 "그라파나 보세요"라고 한다면 이 조합을 쓰고 있다. 다만 HPA가 기본으로 참조하는 CPU와 메모리 메트릭은 이 구성과 별개인 **metrics-server**라는 경량 수집기에서 온다. Prometheus 쪽 메트릭이 HPA에 연결되는 것은 요청 수 같은 커스텀 메트릭으로 스케일할 때다.

## 그 밖에 마주치는 것들

주 흐름에 포함되지는 않지만 클러스터를 살펴보다 보면 반드시 마주치는 용어도 있다.

Deployment 외에도 다른 **워크로드 종류**가 있다. SSR/BFF는 거의 항상 Deployment지만, `kubectl get pods -A`로 클러스터 전체를 보면 다른 형태의 파드들이 함께 보인다.

- **DaemonSet**: 모든 노드에 하나씩 띄우는 형태. 로그 수집기(Fluent Bit 등)나 노드 모니터링 에이전트가 대표적이다.
- **StatefulSet**: 파드마다 고정된 이름과 저장소를 제공한다. 무상태 웹 서비스와 달리, 데이터베이스처럼 파드를 소모품으로 취급하기 어려운 워크로드에 쓴다.
- **Job / CronJob**: 끝이 있는 작업을 한 번(Job) 또는 주기적으로(CronJob) 실행한다. 배치성 작업에 쓴다.

**PDB**(PodDisruptionBudget)는 "동시에 내려가도 되는 파드 수의 한도"를 정하는 오브젝트다. 노드 교체나 클러스터 정리처럼 **노드를 비우는 관리 작업**에 적용되는 안전장치라서, OOMKill이나 크래시 같은 사고는 물론이고 파드를 직접 삭제하거나 새 버전을 배포하는 것도 막지 않는다.[^14] [파드의 삶과 죽음 편](/2026/08/k8s-for-frontend-4)에서 다시 나온다.

**kubeconfig**와 **컨텍스트**(context)는 kubectl이 어느 클러스터의 어느 계정으로 요청을 보낼지 담는 설정이다. dev와 prod 클러스터를 오갈 때 `kubectl config use-context`로 전환한다. 현재 컨텍스트를 확인하지 않고 명령을 실행하는 습관은 위험하다.

이 글에서 설명한 내용을 실제로 확인할 때 쓰는 기본 kubectl 명령은 다섯 개다.

| 명령                                 | 용도                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| `kubectl get pods`                   | 파드 목록과 상태(Running, Pending, CrashLoopBackOff...)                      |
| `kubectl describe pod <이름>`        | 파드 하나의 상세. 이벤트, 종료 코드, probe 실패 이력                         |
| `kubectl logs -f <이름>`             | 파드의 stdout 로그 스트림. `--previous`를 붙이면 직전에 죽은 컨테이너의 로그 |
| `kubectl exec -it <이름> -- sh`      | 파드 안에서 셸 실행. 컨테이너 내부 확인용                                    |
| `kubectl rollout undo deploy/<이름>` | 직전 버전으로 롤백                                                           |

## 헷갈리기 쉬운 쌍들

경계가 흐려지기 쉬운 개념 쌍을 따로 모아 정리한다. 용어를 아는 것보다 이 구분들이 실무 대화의 정확도를 더 좌우한다고 생각한다.

**컨테이너와 파드.** 컨테이너는 격리된 채 실행되는 프로세스이고, 파드는 그 컨테이너 한 개 이상을 묶어 IP와 자원 계약을 붙인 쿠버네티스의 관리 단위다. 대부분의 파드는 컨테이너 하나라서 일상 대화에서는 섞어 써도 통하지만, 사이드카(앱 옆에 붙는 보조 컨테이너)가 있으면 구분해야 한다. 로그 수집기 컨테이너와 앱 컨테이너가 한 파드에 있으면, 그 둘은 IP를 공유하고, 같은 노드에 함께 배치되고, 파드가 삭제될 때 함께 정리된다. 다만 한쪽 컨테이너가 죽으면 그 컨테이너만 다시 뜬다.

**requests와 limits.** requests는 배치와 배분의 기준이 되는 예약이고, limits는 실제 사용을 막는 상한이다. requests를 넘게 쓰는 것은 정상일 수 있지만(예약보다 많이 쓰는 중), limits를 넘으면 스로틀이나 OOMKill이다.

**liveness와 readiness.** liveness는 재시작 여부를, readiness는 트래픽을 받을지 결정한다. liveness에 실패하면 컨테이너를 종료하고 다시 띄우며, readiness에 실패하면 트래픽만 뺀다. 회복 가능한 일시적 문제(다운스트림 지연 등)를 liveness에 걸면 회복되기는커녕 재시작이 연쇄로 일어난다.

**파드 스케일링과 노드 스케일링.** HPA는 파드 개수를, Cluster Autoscaler와 Karpenter는 노드(서버) 개수를 조정한다. 스케일 아웃을 했는데 파드가 Pending에 머문다면, 대개 파드는 늘렸지만 배치할 노드가 없어 노드 오토스케일러를 기다리는 상태다.

**Namespace와 namespace.** 쿠버네티스의 Namespace는 클러스터를 나누는 논리적 칸막이, 리눅스의 namespace는 컨테이너를 만드는 커널 격리 장치다. 철자까지 같지만 서로 관련이 없다.

**이미지와 컨테이너.** 이미지는 파일 스냅샷(저장된 것), 컨테이너는 그것을 실행한 것(실행 중인 것)이다. 같은 이미지로 컨테이너 백 개를 띄울 수 있다. 클래스와 인스턴스의 관계로 비유되곤 한다.

**컨테이너 재시작과 파드 재생성.** liveness 실패나 크래시로 재시작하면 **같은 파드 안에서** 컨테이너만 다시 뜬다. 파드 이름과 IP는 그대로고 `restartCount`가 올라간다. 반면 배포나 축출로 파드가 내려가면 기존 파드는 없어지고, ReplicaSet이 **새 이름의 새 파드**를 만든다. "파드가 재시작됐다"는 말이 실제로는 이 둘 중 무엇이었는지에 따라 조사 방향(앱 크래시인가, 스케줄링이나 배포 이벤트인가)이 달라진다.

## 용어 인덱스

시리즈 어느 편에서든 다시 찾아볼 수 있게, 이 글의 용어를 표 하나로 모아 둔다. "자세히" 열에는 그 용어를 실측으로 깊게 다루는 편을 적었다.

| 용어                                 | 한 줄 정의                                                           | 자세히                                         |
| ------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------- |
| 이미지 / 레이어                      | 앱 실행에 필요한 파일 전체의 스냅샷 / 그것을 이루는 파일 변경분 묶음 | 2편                                            |
| 레지스트리                           | 이미지 저장소. 노드가 여기서 이미지를 내려받는다                     | 2편                                            |
| 컨테이너                             | 이미지를 실행한 것. 실체는 격리 장치를 적용한 프로세스               | 2편                                            |
| cgroup / namespace(리눅스)           | 컨테이너 격리의 두 축. 사용량 제한 / 보이는 범위 분리                | 2편                                            |
| 파드(Pod)                            | 컨테이너 묶음 + IP + 자원 계약. 실행과 관리의 최소 단위              | 2편                                            |
| 노드(Node)                           | 파드가 올라가는 서버. 청구서의 단위                                  | 2편, 사이징 글                                 |
| 컨트롤 플레인                        | API 서버, etcd, 스케줄러 등 결정을 내리는 쪽                         | 2편                                            |
| kubelet                              | 노드마다 상주하며 파드를 실제 프로세스로 만드는 에이전트             | 2편                                            |
| Deployment / ReplicaSet              | "N개 유지" 선언 / 그 개수를 지키는 중간 관리자                       | 2편                                            |
| 레이블 / 셀렉터                      | 오브젝트를 묶는 키-값 태그와 그것을 고르는 조건                      | 이 글                                          |
| 롤링 업데이트                        | 새 파드를 늘리고 옛 파드를 줄이며 점진적으로 교체하는 배포 방식      | [삶과 죽음 편](/2026/08/k8s-for-frontend-4)    |
| requests / limits                    | 자원의 예약량 / 상한. 배치와 배분, 제한의 기준                       | 사이징 글                                      |
| OOMKilled (137)                      | 메모리 부족(주로 limit 초과)으로 커널이 프로세스를 죽인 것           | 사이징 글                                      |
| CrashLoopBackOff                     | 반복 크래시로 재시작 간격이 지수적으로 벌어진 상태                   | [삶과 죽음 편](/2026/08/k8s-for-frontend-4)    |
| probe (startup/readiness/liveness)   | kubelet의 건강 검사 3종. 시작/트래픽 수신/생존 판정                  | [삶과 죽음 편](/2026/08/k8s-for-frontend-4)    |
| SIGTERM / grace period               | 종료 예고 신호와 유예 시간. 그레이스풀 셧다운에 사용                 | [삶과 죽음 편](/2026/08/k8s-for-frontend-4)    |
| Service / ClusterIP                  | 파드들 앞의 고정 접속 지점 / 그 가상 IP                              | [트래픽 편](/2026/08/k8s-for-frontend-3)       |
| Endpoints / EndpointSlice            | Service 뒤의 파드 주소와 준비 상태 목록. 표준은 EndpointSlice        | [트래픽 편](/2026/08/k8s-for-frontend-3)       |
| Ingress                              | 외부 HTTP 트래픽의 L7 라우팅 규칙                                    | [트래픽 편](/2026/08/k8s-for-frontend-3)       |
| 클러스터 내부 DNS                    | Service 이름을 주소로 만들어 주는 CoreDNS                            | [트래픽 편](/2026/08/k8s-for-frontend-3)       |
| Pending / ImagePullBackOff / Evicted | 시작 대기(주로 배치 대기) / 이미지 풀 실패 / 노드 압박으로 축출됨    | 이 글                                          |
| Namespace(쿠버네티스)                | 클러스터를 나누는 논리적 칸막이                                      | -                                              |
| ConfigMap / Secret                   | 설정과 비밀값을 이미지 밖에서 주입하는 통로                          | -                                              |
| HPA                                  | 메트릭 기반으로 파드 개수를 조절하는 오토스케일러                    | [오토스케일링 편](/2026/08/k8s-for-frontend-5) |
| Cluster Autoscaler / Karpenter       | 노드 개수를 조절하는 오토스케일러                                    | 사이징 글                                      |
| stdout 로그 / `logs --previous`      | 로그는 파일이 아니라 stdout으로 / 직전 컨테이너의 로그 조회          | 이 글                                          |
| Prometheus / Grafana                 | 메트릭 시계열 저장소 / 그것을 보는 대시보드                          | -                                              |
| DaemonSet / StatefulSet / CronJob    | 노드마다 하나 / 고정 신원 / 주기 실행 워크로드                       | -                                              |
| PDB                                  | 노드를 비울 때 동시에 내려가도 되는 파드 수의 한도                   | [삶과 죽음 편](/2026/08/k8s-for-frontend-4)    |
| Helm / Kustomize                     | 매니페스트를 템플릿 / 오버레이로 관리하는 도구                       | -                                              |
| apiVersion / kind / metadata / spec  | 대부분의 매니페스트에 공통으로 들어가는 기본 필드                    | 이 글                                          |
| kubectl explain                      | 매니페스트 필드의 설명과 타입을 터미널에서 조회                      | 이 글                                          |
| kubectl                              | API 서버에 요청을 보내는 공식 CLI                                    | 전체                                           |

## 마치며

컨트롤 플레인이 기록된 상태를 근거로 결정하고 kubelet이 그 결정을 실행한다. 파드는 소모품이고, 우리가 관리하는 것은 Deployment라는 선언이다. requests는 예약, limits는 상한이며, probe 결과에 따라 트래픽을 빼거나 컨테이너를 재시작한다. Service는 readiness를 통과한 파드로 새 연결을 보내고, 파드 수는 HPA가, 노드 수는 노드 오토스케일러가 조정한다.

다만 여기까지는 정의와 관계를 정리한 것이고, 각 개념이 실제로 그렇게 동작하는지는 아직 확인하지 않았다. 다음 편들에서는 컨테이너가 정말로 호스트의 프로세스인지 PID로 확인하고, 이미지의 1.72GB가 어떻게 구성되는지 레이어를 살펴보고, ClusterIP라는 가상 IP를 네트워크 규칙에서 확인한다. [2편](/2026/08/k8s-for-frontend-2)에서는 컨테이너와 파드부터 직접 실행하고 측정한다.

[^1]: [Kubernetes Components](https://kubernetes.io/docs/concepts/overview/components/) (Kubernetes 문서). 컨트롤 플레인과 노드의 구성 요소를 정리한 문서다.

[^2]: [Controllers](https://kubernetes.io/docs/concepts/architecture/controller/) (Kubernetes 문서). 현재 상태를 원하는 상태에 가깝게 만드는 일을 온도 조절기에 빗대 설명한다.

[^3]: [Deployments: Clean up Policy](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#clean-up-policy) (Kubernetes 문서). 기본값 10과, 0으로 두면 롤백할 수 없다는 주의가 적혀 있다.

[^4]: [Liveness, Readiness, and Startup Probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/#liveness-probe) (Kubernetes 문서). liveness를 잘못 구현하면 장애가 연쇄로 번질 수 있다고 경고한다.

[^5]: [Resource Management for Pods and Containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/#requests-and-limits) (Kubernetes 문서). CPU limit은 스로틀로, 메모리 limit은 OOM kill로 집행된다.

[^6]: [Assign Memory Resources to Containers and Pods](https://kubernetes.io/docs/tasks/configure-pod-container/assign-memory-resource/) (Kubernetes 문서). 메모리 limit을 넘긴 예제에서 `exitCode: 137`과 `reason: OOMKilled`를 확인할 수 있다.

[^7]: [Pod Lifecycle: Container restarts](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#restart-policy) (Kubernetes 문서). 10초, 20초, 40초로 늘어나 300초에서 멈춘다.

[^8]: [Pod Lifecycle: Termination of Pods](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination) (Kubernetes 문서). 파드가 종료되는 순서와 유예 시간을 설명한다.

[^9]: [Virtual IPs and Service Proxies](https://kubernetes.io/docs/reference/networking/virtual-ips/) (Kubernetes 문서). kube-proxy가 가상 IP를 구현하는 방식을 모드별로 설명한다.

[^10]: [DNS for Services and Pods](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/) (Kubernetes 문서). Service 이름이 어떤 DNS 이름으로 등록되는지 정리돼 있다.

[^11]: [Horizontal Pod Autoscaling](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/#algorithm-details) (Kubernetes 문서). 사용률은 컨테이너의 resource request에 대한 비율로 계산된다.

[^12]: [How to use environment variables in Next.js](https://nextjs.org/docs/app/guides/environment-variables) (Next.js 문서). 빌드한 뒤에는 이 환경 변수를 바꿔도 앱에 반영되지 않는다고 적혀 있다.

[^13]: [kubectl logs](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_logs/) (Kubernetes 문서). `-p, --previous`는 같은 파드에서 앞서 실행된 컨테이너의 로그를 보여 준다.

[^14]: [Disruptions](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/) (Kubernetes 문서). 자발적 중단과 비자발적 중단을 구분하고, PDB가 비자발적 중단이나 직접 삭제, 롤링 업데이트는 막지 않는다고 설명한다.
