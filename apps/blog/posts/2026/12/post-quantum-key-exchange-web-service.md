---
title: '<em>양자 내성 암호</em>, 웹 개발자가 대응해야 하는 것'
tags:
  - security
  - devops
  - backend
  - networking
  - nodejs
published: true
date: 2026-12-06 18:40:00
description: '2026년 12월 NSA 권고와 AI 기업들의 발표로 다시 주목받는 양자 내성 암호를, 무엇이 문제이고 지금 무엇이 논란인지부터 쉽게 정리한다. 이어서 Node.js로 서버를 만들고 Cloudflare나 AWS 뒤에 리눅스 서버를 두는 웹 개발자가 누구나 할 일과 구성에 따라 할 일을 실측과 함께 나눠 정리한다.'
art:
  undraw: secure-server
---

한 증권사(이하 증권사 A)의 웹 화면이 쓰는 호스트에 하나씩 접속해 보면, HTML과 스크립트, 이미지를 내려주는 호스트는 양자 컴퓨터에 대비한 방식으로 암호화 키를 정한다. 그런데 이름으로 보아 거래, 인증, 알림에 쓰이는 API 호스트는 기존 방식으로 연결된다. 누구나 받을 수 있는 정적 자원은 새 방식으로 보호되는데, 정작 거래 데이터가 오갈 것으로 보이는 호스트는 빠져 있다.

양자 내성 암호(PQC, post-quantum cryptography)는 12월 들어 미국 정부의 권고와 AI 기업들의 발표가 이어지면서 다시 관심을 받고 있다. 이 글은 Node.js로 서버를 만들고, Cloudflare나 AWS(CloudFront, ALB) 뒤에 리눅스 서버를 두는 웹 개발자를 기준으로 쓴다. 무엇이 문제이고 지금 무엇이 논란인지를 먼저 쉽게 정리한 다음, 누구나 할 일과 구성에 따라 할 일을 나눠 국내외 사이트와 AWS API 엔드포인트에서 직접 측정한 값, 로컬과 컨테이너에서 재현한 결과와 함께 다룬다.

> 측정은 2026년 12월 6일, Apple M5와 macOS 27.2.1에서 진행했다. 사이트 측정에는 OpenSSL 4.0.3의 `s_client`를 사용했다. 호스트마다 세 가지 설정으로 한 번씩 접속했고, 본문에는 OpenSSL 기본 설정의 결과를 실었다(나머지 두 설정의 결과는 실험 저장소에 있다). 모두 TCP 위의 TLS 연결이고, 브라우저가 쓸 수 있는 HTTP/3(QUIC)는 재지 않았다. 측정 위치가 한 곳뿐이라 CDN은 다른 지역의 엣지에서 다른 결과를 낼 수 있다. 로컬 재현에는 nginx 1.29.7(OpenSSL 3.6.1로 빌드), Node.js 24.20.0(OpenSSL 3.5.7), Chrome 160, macOS 기본 curl 8.7.1(LibreSSL 3.3.6)을 사용했다. 리눅스 배포판과 Node.js 런타임은 Docker 29.4.0에서 각 공식 이미지(arm64)를 내려받아 확인했다. 플랫폼의 기본값은 2026년 12월 6일 기준 공개 문서와 릴리스 노트로 확인했다.
>
> 측정 스크립트와 결과는 [blog-experiments `0076901` pqc-key-exchange](https://github.com/yceffort/blog-experiments/tree/007690176185d10a048a7e8b863a935711c9e6bb/pqc-key-exchange)에 있다. 금융 서비스 호스트는 원문 출력에 호스트 이름과 인증서 주체가 들어 있어서, 이름과 IP, 인증서 주체를 뺀 결과만 실었다.

## 무엇이 문제인가

HTTPS 연결이 시작되면 브라우저와 서버는 먼저 양쪽만 아는 키를 정하고, 그 뒤에 오가는 내용을 모두 이 키로 암호화한다. 이 과정을 **키 교환**이라고 한다. 지금까지 널리 쓰인 키 교환은 X25519 같은 타원 곡선 방식이다. 이 방식은 지금의 컴퓨터로는 사실상 풀 수 없지만, 충분히 큰 양자 컴퓨터가 나오면 풀릴 수 있는 수학 문제에 기대고 있다.

그런 양자 컴퓨터는 아직 없다. 그런데도 지금 바꿔야 하는 이유는, 공격자가 양자 컴퓨터가 나올 때까지 기다릴 필요가 없기 때문이다. NSA 보도자료에도 이 점이 적혀 있다.

> Adversaries are already collecting encrypted information to decrypt once the capabilities become available.

공격자들이 이미 암호화된 정보를 모으고 있고, 풀 수 있는 능력이 생기면 그때 해독하려 한다는 뜻이다. 지금 오가는 암호문은 당장 읽을 수 없어도, 저장해 두었다가 양자 컴퓨터가 나온 뒤에 풀면 된다. 이런 공격을 흔히 "지금 수집하고 나중에 해독한다(harvest now, decrypt later)"고 부른다. 그래서 키 교환은 양자 컴퓨터가 나오기 전에 바꿔 두어야 한다. 반면 서버가 진짜인지 확인하는 인증서와 서명은 연결을 맺는 순간에만 쓰인다. 나중에 서명을 위조할 수 있게 되더라도 이미 끝난 연결의 내용이 드러나지는 않으므로 키 교환만큼 급하지 않다. NIST가 2026년 10월에 낸 [IR 8547](https://nvlpubs.nist.gov/nistpubs/ir/2026/NIST.IR.8547.pdf)에도 같은 이유로 둘의 전환 시점이 따로 적혀 있다. 이 문서에 따르면 미국 행정명령 14412와 OMB 지침 M-26-15는 정부의 가장 민감한 시스템에 키 교환은 2030년 12월 31일까지, 서명은 2031년 12월 31일까지 양자 내성 암호를 적용하라고 정했다. 국내에서는 국가정보원이 2026년 11월 16일 '양자내성암호 전환 가이드북' 초안을 공개하고 국가 중요 시스템의 전환 목표를 2035년에서 2031년으로 앞당겼다고 [보도](https://byline.network/2026/11/16-746/)됐다.

해법은 이미 표준이 됐다. 기존 방식인 X25519와, 양자 컴퓨터로도 풀기 어렵다고 알려진 새 방식 ML-KEM을 함께 써서 키를 만드는 **하이브리드 키 교환**(X25519MLKEM768)이다. 둘 중 하나만 안전해도 키가 안전하다. 최신 브라우저는 이 방식을 이미 기본으로 제시하므로, 실제로 쓰이는지는 서버 쪽 설정에 달려 있다. 앞에서 본 증권사 A의 정적 자원과 API 결과가 다른 것도 이 때문이다.

## 지금 무엇이 논란인가

11월 말부터 일주일 사이에 발표가 연달아 나왔다.

| 날짜      | 발표                                                                                                                                                                                     | 내용                                                                                                                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 11월 30일 | Anthropic [격자 암호 논문 4편](https://github.com/anthropics/formal-math/tree/44431b0b294e191241f480adc840c811fda1f44e/lattices)                                                         | ML-KEM이 기대는 수학 문제(모듈 격자)를 양자 컴퓨터로 기존보다 빠르게 푸는 알고리즘을 이론으로 제시했다. 저장소에는 점근적인 결과이고 ML-KEM과 ML-DSA의 실제 매개변수에서는 실용적이지 않다고 적혀 있다 |
| 12월 2일  | NSA [권고](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/) | AI 기업들이 "현재 쓰이는 일부 암호 체계의 보안에 영향을 주는 최근 발견"을 알려 왔다며 양자 내성 암호 전환을 즉시 앞당기라고 권고했다                                                                   |
| 12월 2일  | NSA, CISA, 백악관 국가사이버국장실(ONCD)의 [정부 공동 성명](https://www.cisa.gov/news-events/news/joint-statement-recent-advances-cryptographic-and-cybersecurity-capabilities)          | AI 기업들이 알려 온 발견이 지금 쓰는 일부 암호에 영향을 주지만, 당장 광범위한 위협은 아니라고 평가했다. 그래도 전환은 서둘러야 한다고 했다                                                             |
| 12월 5일  | Anthropic과 OpenAI의 [공동 성명](https://www.anthropic.com/news/joint-statement-cryptography)                                                                                            | 미공개 모델을 시험하다 각자 인터넷을 보호하는 암호 일부에서 수학적 약점을 찾았다고 밝혔다. NIST 양자 내성 표준은 다른 수학에 기대고 있어 영향이 없고, 격자 논문과도 관계없다고 했다                    |

논란은 두 가지다. 하나는 새 표준인 ML-KEM이 흔들리는 것 아니냐는 것이다. 격자 논문이 ML-KEM의 바탕인 모듈 격자를 다루고 있어 그 의미를 따지는 분석 글이 여러 편 나왔지만, 논문 저장소의 설명대로 실제 키 크기에서 쓸 수 있는 공격은 아니다. 다른 하나는 AI가 찾았다는 약점이 무엇이냐는 것이다. 공동 성명에는 약점이 "기반 수학에 있고 원래부터 있던 것"이라고만 적혀 있고, 어떤 알고리즘인지와 찾은 방법은 공개하지 않았다. 위험이 얼마나 큰지 판단할 정보는 아직 나오지 않았다.

다만 웹 개발자가 할 일은 이 논란과 관계없이 같다고 생각한다. 하이브리드 키 교환은 두 방식 중 하나만 안전하면 키도 안전하기 때문이다. 지금 쓰는 암호에 약점이 있다면 ML-KEM이, ML-KEM에 아직 모르는 약점이 있다면 X25519가 키를 지킨다. NSA 권고문도 하이브리드 키 교환이 필요하면 RFC 10024를 따르라고 적고 있다. 표준과 브라우저는 준비돼 있으니, 남은 일은 내 서비스의 어느 구간에 하이브리드가 빠져 있는지 찾아 채우는 것이다.

## 이 글에 나오는 용어

여기부터는 설정과 측정 결과를 읽는 데 필요한 용어다. HTTPS 연결이 시작될 때 일어나는 일을 순서대로 따라가며 정리한다.

브라우저가 `https://` 주소에 접속하면 본문을 주고받기 전에 **TLS 핸드셰이크**를 한다. 클라이언트와 서버가 어떤 암호 방식을 쓸지 정하고, 양쪽만 아는 키를 만드는 첫 메시지 교환이다. 클라이언트가 먼저 **ClientHello**를 보내고 서버가 **ServerHello**로 답한다. TLS 1.3에서는 이 두 메시지로 키 교환이 끝나고, 서버는 같은 응답에 이어 인증서와 서명을 보내 자신이 진짜 서버임을 증명한다. 클라이언트는 이를 확인한 뒤 바로 HTTP 요청을 암호화해 보내므로, 재요청이 없으면 왕복 한 번 만에 요청을 보낼 수 있다.

키 교환에서는 양쪽이 공개해도 되는 값만 주고받는데도 같은 비밀 값을 얻을 수 있는 수학을 쓰고, 이 비밀 값에서 나머지 핸드셰이크와 HTTP 본문을 암호화할 **대칭 키**를 만든다. 키 교환에 쓰는 방식 하나하나를 TLS에서는 **그룹**(named group)이라고 부른다.

| 용어                          | 뜻                                                                                                                                                                                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| X25519                        | 하이브리드 이전에 브라우저가 기본으로 쓰던 키 교환 그룹. 타원 곡선 Curve25519 위에서 디피-헬먼 방식(ECDH)으로 비밀 값을 만든다                                                                                                                                                                                |
| P-256                         | 미국 NIST가 정한 타원 곡선을 쓰는 키 교환 그룹. 도구에 따라 secp256r1, prime256v1로도 표기한다                                                                                                                                                                                                                |
| 고전 방식                     | X25519, P-256처럼 양자 컴퓨터에 대비하지 않은 기존 방식. 충분히 큰 양자 컴퓨터가 나오면 풀릴 수 있는 수학 문제에 기대고 있다                                                                                                                                                                                  |
| ML-KEM                        | NIST가 2024년 FIPS 203으로 표준화한 양자 내성 키 교환 방식. 키 캡슐화 방식(KEM)이라, 공개 키를 받은 쪽이 그 키로 비밀 값과 암호문을 함께 만들어 암호문만 돌려주고, 개인 키를 가진 쪽이 암호문을 풀어 같은 비밀 값을 얻는다. 매개변수 세트는 ML-KEM-512, 768, 1024 세 가지이고 768은 보안 강도가 중간인 세트다 |
| X25519MLKEM768                | X25519와 ML-KEM-768을 함께 수행하고 두 비밀 값을 이어 붙여 키를 만드는 **하이브리드** 그룹. 둘 중 하나만 안전해도 키가 안전하다                                                                                                                                                                               |
| 지원 목록(`supported_groups`) | ClientHello에 담는 "이 그룹들을 쓸 수 있다"는 목록                                                                                                                                                                                                                                                            |
| 키 공유(`key_share`)          | ClientHello에 미리 계산해서 담아 보내는 키 재료. 서버가 이 중 하나를 고르면 왕복 한 번으로 끝난다                                                                                                                                                                                                             |
| HelloRetryRequest             | 서버가 고른 그룹이 지원 목록에는 있지만 키 공유는 없을 때, 그 그룹의 키 공유를 다시 보내 달라고 하는 응답. 왕복이 하나 늘어난다                                                                                                                                                                               |
| 인증서와 서명                 | 접속한 서버가 진짜인지 확인하는 수단. 인증서에는 인증 기관의 서명이 붙어 있고, 서버는 핸드셰이크 중에 인증서의 개인 키로 서명을 만들어 그 인증서의 주인임을 증명한다. 키 교환과는 별개다                                                                                                                      |
| OpenSSL                       | nginx와 Node.js가 TLS를 처리할 때 쓰는 라이브러리. 3.5부터 ML-KEM이 들어갔다                                                                                                                                                                                                                                  |

정리하면, 최신 브라우저는 ClientHello에 "X25519MLKEM768과 X25519를 쓸 수 있다"고 적고 두 그룹의 키 공유를 함께 보낸다. 서버가 X25519MLKEM768을 고르면 양자 내성 키 교환이 되고, X25519나 P-256을 고르면 고전 방식이 된다. 이 글에서 "하이브리드로 연결됐다"는 말은 서버가 X25519MLKEM768을 골랐다는 뜻이다.

## 표준과 브라우저는 이미 준비돼 있다

X25519MLKEM768은 2026년 8월 [RFC 10024](https://www.rfc-editor.org/rfc/rfc10024)로 표준이 됐고, TLS에서 쓰는 그룹 번호는 0x11EC(4588)다. RFC 10024는 "하이브리드"를 여러 알고리즘을 동시에 써서 그중 하나만 안전해도 보안이 유지되는 방식으로 정의한다. 대가는 크기다. X25519 키 공유는 32바이트인데, X25519MLKEM768은 클라이언트의 키 공유가 1216바이트(ML-KEM 1184바이트와 X25519 32바이트), 서버의 키 공유가 1120바이트다.

브라우저는 이미 이 방식을 기본으로 제시한다. Chrome은 데스크톱 131부터([Google 보안 블로그](https://security.googleblog.com/2024/09/a-new-path-for-kyber-on-web.html)), Android는 133부터(Chromium [커밋](https://chromium.googlesource.com/chromium/src/+/ed1a8b05afa0cd16e9aa7e7c9b64041f8575f463)과 릴리스 태그 기준) X25519MLKEM768을 기본으로 쓴다. iOS의 Chrome은 WebKit을 쓰므로 OS를 따르는데, Apple은 iOS 26과 macOS 26부터 URLSession과 Network framework가 하이브리드를 기본으로 제시한다고 [밝혔다](https://support.apple.com/en-us/122756). Firefox는 데스크톱 132([버그 1919097](https://bugzilla.mozilla.org/show_bug.cgi?id=1919097)), Android 145([버그 1989986](https://bugzilla.mozilla.org/show_bug.cgi?id=1989986))부터다.

이 버전들은 모두 RFC보다 먼저 나왔다. 브라우저는 표준이 확정되기 전부터 같은 방식으로 구현해 왔으므로, RFC가 나왔다고 브라우저를 업데이트할 필요는 없다. 이보다 오래된 브라우저는 하이브리드를 쓰지 못하고 보통 X25519 같은 고전 방식으로 연결된다.

Cloudflare는 2026년 9월 [글](https://blog.cloudflare.com/post-quantum-visibility/)에서 Cloudflare로 들어오는 브라우저 트래픽의 약 70%가 방문자와 Cloudflare 사이 연결에서 하이브리드 ML-KEM을 쓴다고 밝혔다. 클라이언트는 이렇게 준비돼 있으니 남은 일은 서버 쪽이다.

다만 모든 것을 확인할 필요는 없다. 이번 측정에서 Vercel, CloudFront, Cloudflare처럼 CDN이나 플랫폼을 앞단에 둔 호스트는 따로 설정하지 않아도 하이브리드로 연결됐고, 하이브리드가 빠진 곳은 직접 운영하는 서버나 오래된 런타임처럼 TLS를 직접 처리하는 곳이었다. 그래서 아래에서는 누구나 할 일 세 가지를 먼저 다루고, 내 구성에 해당할 때만 볼 것과 문제가 생겼을 때 볼 것을 그 뒤에 나눠 정리한다.

## 모두가 할 것

서비스 구성과 관계없이 확인할 세 가지다.

### 중요한 호스트부터 찾는다

> **확인할 것**
>
> 거래, 결제, 인증, 개인정보가 오가는 API와 웹소켓, 서버가 부르는 주요 외부 API의 호스트 목록. 로그인과 주요 사용자 흐름을 브라우저 개발자 도구의 Network 탭으로 기록하고 서버의 외부 호출 로그와 맞춰 본다. 빠진 호스트는 빌드 결과물에서 주소를 뽑아 보완한다
>
> ```sh
> # (보완용) 빌드 결과물(.next/static, dist)과 .env 파일에서
> # https://, wss://로 시작하는 주소를 찾아 중복 없이 출력한다
> # 없는 경로나 파일은 건너뛴다(2>/dev/null). .env 파일 이름은 프로젝트에 맞게 바꾼다
> # -r 하위 폴더까지, -h 파일 이름 생략, -o 일치한 부분만, -E 확장 정규식
> grep -rhoE '(https|wss)://[A-Za-z0-9.-]+' \
>   .next/static dist .env .env.local .env.production 2>/dev/null | sort -u
> ```
>
> **할 것**
>
> 나중에 해독됐을 때 잃는 것이 큰 호스트부터 우선순위를 매긴다

페이지를 연 호스트만 확인하면 증권사 A는 하이브리드에 대응한 것으로 보인다. 웹 화면이 내려받는 스크립트 번들에서 호스트 이름을 뽑아 같은 방식으로 접속해 보면 결과가 달라진다. 용도는 호스트 이름으로 추정했다.

| 용도(이름으로 추정)        | 앞단(응답 헤더) | 협상 결과      |
| -------------------------- | --------------- | -------------- |
| 웹 화면, 정적 자원, 이미지 | CloudFront      | X25519MLKEM768 |
| 정보 조회 API              | CloudFront      | X25519MLKEM768 |
| 거래 API                   | nginx           | P-256          |
| 인증 API                   | nginx           | P-256          |
| 알림(SSE)                  | nginx           | P-256          |
| 실시간 시세(웹소켓)        | 확인 안 됨      | X25519         |

CloudFront 뒤에 있는 호스트는 하이브리드로 연결됐다. CloudFront는 공개 문서상 브라우저와의 연결에 하이브리드를 기본으로 쓴다. 응답 헤더에 nginx가 찍히는 호스트는 OpenSSL 기본값으로 접속하면(하이브리드와 X25519의 키 공유를 보내고 P-256은 지원 목록에만 넣는다) P-256 키 공유를 다시 요구했고, 지원 목록을 X25519MLKEM768과 X25519로만 채우면 접속을 거부했다. 보호가 필요한 정도로 따지면 순서가 거꾸로다. 정적 자원과 공개 시세는 누구나 받을 수 있는 데이터라 나중에 해독되더라도 드러나는 것이 거의 없지만, 이름대로 쓰인다면 거래와 인증 API에는 계좌, 주문, 세션 정보가 오갈 것이다. CDN이 기본값으로 켜 준 구간만 보고 "대응했다"고 판단하면 정작 보호할 데이터가 빠진다.

### 그 호스트들이 하이브리드로 연결되는지 확인한다

> **확인할 것**
>
> 호스트마다 OpenSSL 3.5 이상의 `s_client`로 접속했을 때 `Protocol version: TLSv1.3`과 `Negotiated TLS1.3 group: X25519MLKEM768`이 찍히는지
>
> ```sh
> # TLS 1.3으로만 접속해(-tls1_3) 결과를 짧게 출력하고(-brief), 프로토콜과 키 교환 줄만 남긴다
> # </dev/null은 접속 직후 바로 끝내기 위한 것이다
> # 하이브리드면 "Negotiated TLS1.3 group: X25519MLKEM768"이 찍히고,
> # 고전 방식이면 "Peer Temp Key: X25519, 253 bits"처럼 찍힌다
> # 키 교환 방식만 보는 명령이라 인증서가 유효한지는 확인하지 않는다.
> # 아무 줄도 나오지 않으면 접속 자체가 실패한 것이니 grep 없이 다시 실행해 오류를 본다
> openssl s_client -connect api.example.com:443 -servername api.example.com \
>   -tls1_3 -brief </dev/null 2>&1 | grep -E 'Protocol|group|Temp Key'
> ```
>
> **할 것**
>
> 하이브리드가 아닌 호스트는 TLS를 어디서 처리하는지(CDN, 로드 밸런서, 직접 운영하는 서버) 확인하고, 아래 "구성별로 할 것"에서 해당하는 부분을 본다

macOS 기본 `openssl`과 `curl`은 LibreSSL 3.3.6이라 하이브리드를 시험할 수 없으니, Homebrew의 OpenSSL처럼 3.5 이상을 쓴다. 하이브리드로 연결되면 다음처럼 마지막 줄에 `Negotiated TLS1.3 group`이 찍힌다.

```text
Protocol version: TLSv1.3
Ciphersuite: TLS_AES_128_GCM_SHA256
Peer certificate: CN=yceffort.kr
Signature type: rsa_pss_rsae_sha256
Negotiated TLS1.3 group: X25519MLKEM768
```

`-tls1_3`을 붙이는 이유는 TLS 1.2로 내려가 접속에 성공한 것을 지원으로 잘못 읽지 않기 위해서다. 이번 측정에서도 이 옵션 없이 하이브리드만 제시하자 TLS 1.2로만 연결되는 호스트와 AWS Lambda API 엔드포인트가 TLS 1.2로 내려가 접속에 성공했다. 하이브리드는 TLS 1.3에서만 정의되므로, TLS 1.2로만 연결되는 서버는 설정을 바꾸기 전에 프로토콜부터 올려야 한다.

국내외 사이트 27개 호스트에 OpenSSL 기본 설정으로 접속한 결과는 다음과 같다(증권사 A의 나머지 호스트는 앞 표에 있다).

| 호스트                                           | 앞단(응답 헤더) | 협상 결과       |
| ------------------------------------------------ | --------------- | --------------- |
| `yceffort.kr`                                    | Vercel          | X25519MLKEM768  |
| `www.naver.com`, `m.naver.com`, `news.naver.com` | nfront          | X25519MLKEM768  |
| `s.pstatic.net`, `ssl.pstatic.net`               | 확인 안 됨      | X25519MLKEM768  |
| `www.coupang.com`                                | Akamai          | X25519MLKEM768  |
| `www.google.com`, `www.googletagmanager.com`     | Google          | X25519MLKEM768  |
| `www.cloudflare.com`                             | Cloudflare      | X25519MLKEM768  |
| `github.com`                                     | 확인 안 됨      | X25519          |
| 증권사 A 웹 화면                                 | CloudFront      | X25519MLKEM768  |
| 증권사 B, C, D                                   | 확인 안 됨      | X25519(TLS 1.3) |
| 증권사 E                                         | 확인 안 됨      | X25519(TLS 1.2) |
| 은행 A, B                                        | 확인 안 됨      | P-256(TLS 1.2)  |
| 핀테크 서비스 A                                  | nginx           | P-256(TLS 1.2)  |

하이브리드로 연결된 호스트는 모두 응답 헤더나 인증서로 보아 CDN이나 대형 플랫폼을 앞단에 둔 곳이었다. `pstatic.net`은 응답 헤더에 앞단이 찍히지 않지만 인증서 주체가 네이버다. 응답 헤더에 앞단이 드러나지 않거나 nginx가 찍히는 금융 서비스 호스트 중에는 하이브리드를 협상한 곳이 없었고, 네 곳은 아직 TLS 1.2로만 연결됐다.

### Node.js의 OpenSSL을 확인한다

> **확인할 것**
>
> API 서버, 배치, Lambda 함수에서 Node.js가 쓰는 OpenSSL이 3.5 이상인지
>
> ```sh
> # 이 Node.js가 쓰는 OpenSSL 버전을 출력한다(-p는 식을 실행하고 결과를 출력하는 옵션)
> node -p process.versions.openssl
> # 3.5.9  → 3.5 이상: 하이브리드를 제시한다
> # 3.0.19 → 3.5 미만: 고전 방식으로만 연결된다
> ```
>
> **할 것**
>
> 3.5 미만이면 Node.js 22.20, 24.5 이상의 공식 빌드나 Lambda `nodejs:22`, `nodejs:24` 런타임으로 올린다. 올린 뒤에는 배포할 이미지에서 실제 코드로 주요 외부 API를 한 번씩 호출해 본다

Node.js 서버가 AWS SDK로 S3나 KMS를 부르거나 결제사 API를 부를 때는 서버가 클라이언트다. 이때 하이브리드를 제시하는지는 Node.js가 쓰는 OpenSSL이 정한다. Node.js는 `tls.DEFAULT_ECDH_CURVE`가 `auto`라 기본 설정에서는 OpenSSL의 기본 목록을 그대로 쓰기 때문이다. 공식 배포판은 [22.20.0](https://nodejs.org/en/blog/release/v22.20.0)부터 OpenSSL 3.5.2를, [24.5.0](https://nodejs.org/en/blog/release/v24.5.0)부터 OpenSSL 3.5.1을 함께 넣는다. 코드에서 `ecdhCurve`를 지정했거나 `maxVersion`을 TLS 1.2로 묶은 `tls.connect`, `https.Agent`가 있다면 그 설정이 우선한다.

다만 Node.js의 메이저 버전만 보고 판단하면 틀릴 수 있다. 공식 이미지, Lambda 이미지, 배포판 패키지가 서로 다른 OpenSSL을 쓰기 때문이다. 각 이미지에서 로컬 nginx(그룹 설정 없음)에 접속하고, Node.js가 보고한 값과 nginx 로그에 남은 값을 비교했다.

| 런타임                            | Node.js | OpenSSL | nginx 로그                        | `getEphemeralKeyInfo()`                      |
| --------------------------------- | ------- | ------- | --------------------------------- | -------------------------------------------- |
| `node:20-slim`                    | 20.20.2 | 3.0.19  | X25519                            | `{type: 'ECDH', name: 'X25519', size: 253}`  |
| `node:22-slim`                    | 22.23.5 | 3.5.9   | X25519MLKEM768                    | `{}`                                         |
| `node:24-slim`                    | 24.23.0 | 3.5.9   | X25519MLKEM768                    | `{type: 'TLSGroup', name: 'X25519MLKEM768'}` |
| Lambda `nodejs:20`                | 20.20.2 | 3.2.6   | X25519                            | `{type: 'ECDH', name: 'X25519', size: 253}`  |
| Lambda `nodejs:22`                | 22.23.5 | 3.5.9   | X25519MLKEM768                    | `{}`                                         |
| Lambda `nodejs:24`                | 24.23.0 | 3.5.9   | X25519MLKEM768                    | `{type: 'TLSGroup', name: 'X25519MLKEM768'}` |
| Debian 13 `apt install nodejs`    | 20.19.2 | 3.5.10  | X25519MLKEM768                    | `{}`                                         |
| Ubuntu 24.04 `apt install nodejs` | 18.19.1 | 3.0.13  | X25519(yceffort.kr 접속으로 확인) | `{type: 'ECDH', name: 'X25519', size: 253}`  |

같은 Node.js 20이라도 공식 이미지(OpenSSL 3.0.19)와 Lambda 이미지(OpenSSL 3.2.6)는 고전 방식이고, Debian 13의 패키지는 하이브리드다. 배포판 패키지는 시스템의 `libssl.so.3`에 링크돼 있어서 배포판의 OpenSSL 버전을 따라가기 때문이다. 확인할 값은 Node.js 버전이 아니라 OpenSSL 버전이다. 표는 2026년 12월 6일에 내려받은 이미지 기준이므로, 이미 배포된 함수나 컨테이너는 실행 환경에서 직접 확인해야 한다. Lambda처럼 셸을 쓸 수 없는 환경에서는 코드에서 `process.versions.openssl` 값을 로그로 남겨 확인한다.

이번에 확인한 AWS 엔드포인트는 대부분 준비돼 있었다. AWS 서울 리전 API 엔드포인트에 같은 방식으로 접속해 보니 KMS, Secrets Manager, ACM, S3, DynamoDB, STS, SQS, Cognito는 X25519MLKEM768로 연결됐고, Lambda API 엔드포인트만 X25519로 연결됐다. `api.cloudflare.com`도 하이브리드였다. 기본 TLS 설정을 쓰는 서버라면 Node.js의 OpenSSL만 3.5 이상으로 맞춰도 AWS SDK 호출 대부분이 코드를 바꾸지 않고 하이브리드가 된다. 다만 확인한 것은 리전의 기본 엔드포인트라서, 버킷별 S3 주소나 VPC 엔드포인트를 쓴다면 그 주소로 따로 확인해야 한다.

런타임을 올리면 외부 호출의 첫 메시지(ClientHello)가 1.5KB를 넘게 커진다. 대부분은 그대로 동작하지만, 사내 송신 프록시나 오래된 방화벽을 거친다면 이 크기 때문에 연결이 끊길 수 있다. 그래서 올린 뒤에는 실제 코드로 주요 외부 API를 호출해 보고, 끊긴다면 뒤의 "외부 호출이 끊기면 중간 장비를 의심한다"를 보면 된다.

## 구성별로 할 것

브라우저에서 시작한 요청은 Cloudflare나 CloudFront, ALB를 거쳐 서버에 도착한다. TLS 연결은 이 구간마다 따로 맺어지므로 키 교환 방식도 구간마다 따로 정해지고, 할 일은 TLS를 어디서 처리하느냐에 따라 다르다. 내 서비스에 해당하는 부분만 보면 된다.

### Vercel, Cloudflare, CloudFront를 쓴다면

> **확인할 것**
>
> 브라우저에서 엣지까지는 기본으로 하이브리드라 따로 할 일이 거의 없다. 엣지에서 오리진 서버까지가 어떻게 연결되는지만 확인한다
>
> ```sh
> # 오리진 서버가 TLS 1.3을 지원하는지 확인한다(origin.example.com은 오리진 주소)
> openssl s_client -connect origin.example.com:443 -servername origin.example.com \
>   -tls1_3 -brief </dev/null 2>&1 | grep -E 'Protocol|group|Temp Key'
> ```
>
> **할 것**
>
> Cloudflare는 SSL/TLS 암호화 모드를 Full 이상으로 두고 오리진이 TLS 1.3을 지원하게 한다. CloudFront는 오리진 구간을 하이브리드로 바꿀 수 없다는 것을 알아 둔다

| 플랫폼     | 브라우저 → 엣지                                                                                                                                                        | 엣지 → 오리진                                                                                                                                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cloudflare | TLS 1.3 연결 전체([문서](https://developers.cloudflare.com/ssl/post-quantum-cryptography/))                                                                            | 2026년 7월부터 자동으로 하이브리드를 시도([문서](https://developers.cloudflare.com/ssl/origin-configuration/automatic-key-exchange/))                                                                              |
| CloudFront | 2025년 9월부터 모든 보안 정책에 기본 적용, TLS 1.3에서만([공지](https://aws.amazon.com/about-aws/whats-new/2025/09/amazon-cloudfront-TLS-policy-post-quantum-support)) | 오리진 연결에 쓰는 곡선으로 prime256v1, secp384r1, X25519만 문서에 있음([문서](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/secure-connections-supported-ciphers-cloudfront-to-origin.html)) |
| Vercel     | 2025년 11월 7일부터 기본([변경 기록](https://vercel.com/changelog/post-quantum-crypto))                                                                                | 이 글에서는 확인하지 않음                                                                                                                                                                                          |

Cloudflare의 오리진 구간 자동 적용에는 조건이 있다. SSL/TLS 암호화 모드가 Full, Full (strict), Strict 중 하나여야 하고, 오리진이 TLS 1.3을 지원해야 하며, Cloudflare Tunnel로 연결한 오리진은 이 설정과 별개다. Cloudflare가 주기적으로 오리진을 검사해 반영하므로 켠 뒤 적용까지 몇 주가 걸릴 수 있고, 그동안은 오리진 쪽 로그로 실제 그룹을 확인하는 편이 확실하다. 하이브리드를 강제하는 'Post-quantum hybrid' 요구 사항은 지원하지 않는 목적지와의 연결을 525 오류로 끊고, 그 zone에서 실행되는 Workers의 `fetch()`도 여기에 포함되니 켜기 전에 오리진과 외부 호출 대상을 먼저 확인한다.

CloudFront 문서에서 오리진 연결에 쓰는 곡선 목록에는 하이브리드 그룹이 없다. 그러니 증권사 A의 정보 조회 API도 하이브리드인 구간은 브라우저에서 CloudFront까지일 가능성이 높다. CloudFront를 쓴다면 오리진 구간은 설정으로 바꿀 수 없다는 것을 알고 있어야 한다.

### ALB, NLB를 쓴다면

> **확인할 것**
>
> ALB의 HTTPS 리스너와 NLB의 TLS 리스너에 걸린 `SslPolicy`에 `PQ`가 들어 있는지(`CNSA2`가 붙은 정책은 제외)
>
> ```sh
> # 로드 밸런서의 리스너마다 포트, 프로토콜, 보안 정책 이름을 표로 출력한다
> aws elbv2 describe-listeners --load-balancer-arn <로드 밸런서 ARN> \
>   --query 'Listeners[].[Port,Protocol,SslPolicy]' --output table
> ```
>
> **할 것**
>
> X25519MLKEM768을 지원하는 PQ 정책(예: `ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09`)을 지정한다

ALB와 NLB는 만드는 방법에 따라 기본 정책이 다르다. 콘솔에서 만들면 PQ 정책(`ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09`)이 기본이지만, CLI, CloudFormation, CDK처럼 콘솔 밖에서 정책을 지정하지 않고 만들면 `ELBSecurityPolicy-2016-08`이 기본이다([문서](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/describe-ssl-policies.html)). CDK는 `usePostQuantumTlsPolicy` 플래그를 켜면 PQ 정책이 기본이 된다.[^1] 만든 방법보다 실제로 걸린 값이 중요하니, 리스너의 `SslPolicy`를 확인하고 PQ 정책으로 바꾼다. 정책을 바꾸면 허용하는 TLS 버전과 암호 스위트도 함께 바뀌므로, 지금 정책과 비교해 오래된 클라이언트가 끊기지 않는지 먼저 확인한다. 이름에 PQ가 들어가도 CNSA2가 붙은 정책은 하이브리드 없이 ML-KEM-1024와 secp384r1만 쓰므로, 일반 웹 서비스라면 고르지 않는다.

NLB는 TLS 리스너일 때만 이 정책이 적용된다. TCP 리스너는 TLS를 풀지 않고 대상에 그대로 넘기므로, 그 경우에는 대상 서버의 설정이 협상 결과를 정한다. 대상 서버가 nginx라면 아래 nginx 항목을 보면 된다.

로드 밸런서에서 대상 서버까지는 별도 연결이다. ALB의 대상 그룹이 HTTP이거나 NLB TLS 리스너 뒤의 대상 그룹이 TCP라면 이 구간은 암호화되지 않고, HTTPS나 TLS라면 따로 TLS 연결을 맺는다. 이 구간의 정책은 직접 고를 수 없고 리스너 정책들로 정해지는데, 리스너가 PQ 정책을 쓰면 `ELBSecurityPolicy-TLS13-1-0-PQ-2025-09`가 쓰인다. 문서에는 정책 이름까지만 나와 있으니, 대상 서버의 로그로 실제 그룹을 확인하는 편이 확실하다.

### nginx로 TLS를 직접 처리한다면

> **확인할 것**
>
> nginx가 쓰는 OpenSSL이 3.5 이상인지, 최종 설정에 하이브리드를 막는 그룹 설정이 없는지
>
> ```sh
> # nginx를 빌드할 때 쓴 OpenSSL 버전. 실행할 때 쓰는 버전이 다르면 (running with ...)이 함께 찍힌다
> nginx -V 2>&1 | grep -i openssl
> # include한 파일까지 합친 최종 설정을 출력하고(-T), 그룹을 정하는 두 지시어를 찾는다
> # 둘 다 나오지 않으면 기본값(auto)이다. 설정에 오류가 있으면 오류가 먼저 출력된다
> sudo nginx -T | grep -n -E 'ssl_ecdh_curve|ssl_conf_command'
> ```
>
> **할 것**
>
> OpenSSL이 3.5 미만이면 배포판을 올리거나 OpenSSL 3.5 이상으로 빌드된 nginx를 쓴다. `ssl_ecdh_curve`는 `auto`로 두거나, 직접 적어야 한다면 `X25519MLKEM768/X25519:prime256v1:secp384r1`처럼 하이브리드를 `/` 앞에 따로 둔다

직접 운영하는 리눅스 서버에서 nginx가 하이브리드를 쓸 수 있는지는 nginx가 링크한 OpenSSL 버전이 정한다. ML-KEM은 OpenSSL 3.5부터 들어갔고, 3.5는 2030년 4월까지 지원하는 장기 지원 버전이다. 배포판 nginx는 시스템 OpenSSL에 동적으로 링크되므로 배포판의 OpenSSL 버전이 곧 nginx의 한계다. 공식 Docker 이미지에서 확인한 버전은 다음과 같다.

| 배포판, 이미지        | OpenSSL                   | 하이브리드 |
| --------------------- | ------------------------- | ---------- |
| Ubuntu 22.04          | 3.0.2                     | 불가       |
| Ubuntu 24.04          | 3.0.13                    | 불가       |
| Ubuntu 26.04          | 3.5.5                     | 가능       |
| Debian 12             | 3.0.22                    | 불가       |
| Debian 13             | 3.5.9(업데이트 후 3.5.10) | 가능       |
| Amazon Linux 2023     | 3.5.8                     | 가능       |
| `nginx:stable` 이미지 | 3.5.9(nginx 1.30.8)       | 가능       |
| `nginx:alpine` 이미지 | 3.5.9(nginx 1.31.10)      | 가능       |

Ubuntu 24.04 LTS의 배포판 nginx는 설정을 어떻게 바꿔도 하이브리드를 쓸 수 없다. 배포판을 올리거나 OpenSSL 3.5 이상으로 빌드된 nginx(공식 Docker 이미지 등)를 따로 써야 한다. 앞단에 Cloudflare나 CloudFront를 두면 브라우저에서 엣지까지는 하이브리드가 되지만, 엣지에서 이 서버까지는 여전히 이 서버의 OpenSSL을 따른다. `nginx:stable` 이미지에서는 `nginx -V`에 `built with OpenSSL 3.5.7 9 Jun 2026 (running with OpenSSL 3.5.9 29 Sep 2026)`처럼 두 버전이 찍혔는데, 실제로 쓰는 것은 `running with` 쪽이다. 라이브러리를 업데이트한 뒤에는 `reload`가 아니라 재시작해야 실행 중인 프로세스가 새 라이브러리를 쓴다.

OpenSSL 3.5 이상이라면 `ssl_ecdh_curve`를 적지 않는 것이 가장 간단하다. 기본값 `auto`는 [OpenSSL에 내장된 목록](https://nginx.org/en/docs/http/ngx_http_ssl_module.html#ssl_ecdh_curve)을 쓰고, OpenSSL 3.5부터 그 목록이 하이브리드를 맨 앞 묶음에 둔다.[^2]

```c
#define TLS_DEFAULT_GROUP_LIST \
    "?*X25519MLKEM768 / ?*X25519:?secp256r1 / ?X448:?secp384r1:?secp521r1 / ?ffdhe2048:?ffdhe3072"
```

목록을 직접 적는다면 `/`와 `:`의 차이를 알아야 한다. `/`는 선호 순서의 묶음을 나누고, `:`로 이은 그룹은 같은 묶음이 된다. 서버는 앞 묶음부터 보면서, 같은 묶음 안에서는 클라이언트가 키 공유를 보낸 그룹을 우선 고른다. 그래서 콜론으로만 이으면 X25519MLKEM768을 맨 앞에 적어도 하이브리드가 X25519와 같은 묶음에 들어간다. 로컬 nginx에서 확인한 결과다.

| 설정                               | 하이브리드와 X25519 키 공유를 보내는 클라이언트 | X25519 키 공유만 보내는 클라이언트 |
| ---------------------------------- | ----------------------------------------------- | ---------------------------------- |
| 설정 없음(`auto`)                  | X25519MLKEM768                                  | X25519MLKEM768(HelloRetryRequest)  |
| `X25519MLKEM768:X25519:prime256v1` | X25519MLKEM768                                  | X25519                             |
| `X25519MLKEM768/X25519:prime256v1` | X25519MLKEM768                                  | X25519MLKEM768(HelloRetryRequest)  |

브라우저처럼 두 키 공유를 모두 보내는 클라이언트에서는 셋 다 하이브리드지만, 콜론 목록은 키 공유를 하나만 보내는 클라이언트에게 고전 방식을 고른다. 하이브리드를 우선하려고 적은 설정이 기본값보다 하이브리드를 덜 고르는 셈이다. 직접 적을 때는 `/`로 묶음을 나누고, 인증서에 쓴 곡선(P-384 ECDSA 인증서라면 `secp384r1`)과 기존 고전 곡선을 뒤에 남긴다. 고전 곡선을 빼면 macOS 기본 curl처럼 하이브리드를 모르는 클라이언트가 접속하지 못한다. NSA 권고문은 업그레이드 뒤 "non-PQC defaults"를 남기지 말라고 하지만, 이는 클라이언트를 통제할 수 있는 국가안보 시스템 기준이다. 불특정 다수가 접속하는 웹 서비스라면 당분간 고전 곡선을 함께 두는 편이 안전하다고 생각한다.

설정을 지워서 기본값으로 돌릴 때는 상속을 조심해야 한다. `server` 블록에서 `ssl_ecdh_curve`를 지워도 `http` 블록이나 include한 파일에 값이 있으면 그 값을 물려받는다.[^3] 또 `ssl_conf_command Groups ...;`로 그룹을 정한 설정이 있으면, nginx가 이를 나중에 적용하므로 `ssl_ecdh_curve`와 관계없이 그 값이 쓰인다.[^4] 확인할 것의 `nginx -T` 명령이 두 지시어를 함께 찾는 이유다. 설정을 바꾼 뒤에는 `nginx -t`로 문법을 검사하고, 실제 인증서로 TLS 1.2와 1.3 접속을 모두 시험한 다음 일부 서버부터 적용하는 편이 안전하다.

#### P-256만 허용하면 연결할 때마다 한 번 더 오간다

`ssl_ecdh_curve prime256v1`처럼 P-256만 허용하는 서버는 양자 내성과 관계없이 지금도 연결이 느리다. Chrome 160과 Node.js 24의 ClientHello에는 확장 호환성을 시험하려고 넣는 의미 없는 값(GREASE)을 빼면 X25519MLKEM768과 X25519의 키 공유만 들어 있고, P-256은 지원 목록에만 있다. 서버가 고른 그룹의 키 공유가 없으면 서버는 [RFC 8446 4.1.1절](https://www.rfc-editor.org/rfc/rfc8446#section-4.1.1)에 따라 HelloRetryRequest를 보내야 하므로, P-256만 받는 서버는 이 클라이언트들의 새 연결마다 재요청을 보낸다. 로컬에서는 X25519만 제시한 클라이언트가 이런 서버에 아예 접속하지 못했다. 증권사 A의 거래 API에 접속해 핸드셰이크를 기록하면 재요청 과정이 그대로 보인다(OpenSSL은 HelloRetryRequest도 `ServerHello`로 표시한다).

```text
ClientHello, Length=1552    # X25519MLKEM768, X25519 키 공유
ServerHello, Length=84      # HelloRetryRequest: P-256 키 공유를 다시 보내 달라는 요청
ClientHello, Length=365     # P-256 키 공유로 다시 시작
ServerHello, Length=151     # P-256으로 진행
```

이 왕복이 얼마인지는 yceffort.kr에서 반대 방향으로 쟀다. Node.js에서 하이브리드 키 공유를 먼저 보내면 재요청 없이 끝나고, X25519 키 공유만 보내면 Vercel이 하이브리드를 요구하며 재요청한다. 두 조건을 번갈아 20번씩 접속한 중앙값은 다음과 같다.

| 클라이언트 설정          | DNS 조회와 TCP 연결 | TLS 핸드셰이크 | 협상 결과      |
| ------------------------ | ------------------- | -------------- | -------------- |
| 하이브리드 키 공유 먼저  | 11.2ms              | 18.2ms         | X25519MLKEM768 |
| X25519 키 공유만(재요청) | 10.0ms              | 33.7ms         | X25519MLKEM768 |

이번 측정에서는 재요청 조건의 TLS 핸드셰이크가 약 15ms 길었다. 앞 열에는 DNS 조회도 들어 있어 순수한 왕복 시간은 아니지만, 늘어난 시간은 왕복이 하나 더 생기는 것과 비슷한 크기다. 왕복 시간이 긴 모바일 네트워크라면 늘어나는 시간도 그만큼 커진다. 이런 서버라면 `ssl_ecdh_curve`를 `auto`나 `/`로 나눈 하이브리드 우선 목록으로 바꾸는 것만으로, 키 교환이 하이브리드가 되면서 브라우저와의 재요청도 사라진다.

## 문제가 생겼거나 더 확인하고 싶다면

### 외부 호출이 끊기면 중간 장비를 의심한다

> **확인할 것**
>
> 서버에서 외부 API로 나가는 길에 있는 프록시, 방화벽이 커진 첫 메시지를 끊지 않고 통과시키는지. 실제 서버에서 접속해 핸드셰이크가 끝까지 되는지 본다
>
> ```sh
> # 이 서버에서 외부 API로 TLS 접속을 시도한다.
> # OpenSSL 3.5 이상은 기본값으로 하이브리드 키 공유를 넣은 큰 ClientHello를 보낸다
> # 장비가 데이터를 조용히 버리면 응답을 기다리며 멈추므로 timeout으로 10초 제한을 둔다
> timeout 10 openssl s_client -connect api.example.com:443 \
>   -servername api.example.com -brief </dev/null
> ```
>
> **할 것**
>
> 실패하면 고전 방식으로 다시 접속하게 우회하지 말고 장비를 고친다

하이브리드 키 교환으로 바꾸면 클라이언트가 보내는 첫 메시지(ClientHello)가 커진다. 하이브리드 키 공유만 1216바이트라서, TLS 레코드 헤더까지 포함해 실제로 TCP에 실리는 크기로 보면 macOS 기본 curl의 ClientHello는 319바이트인데 하이브리드 키 공유를 넣은 ClientHello는 Node.js 24에서 1586바이트, Chrome 160에서 1949바이트였다.

이 크기는 네트워크 패킷 하나에 다 들어가지 않는다. 이더넷에서 TCP 패킷 하나에 실을 수 있는 데이터는 보통 1460바이트(MSS)라서, 하이브리드 ClientHello는 패킷 두 개로 나뉘어 도착할 수 있다. 문제는 일부 프록시, 방화벽, 로드 밸런서가 첫 메시지는 패킷 하나에 다 들어온다고 가정하고 만들어졌다는 점이다. 이런 장비는 첫 패킷만 읽고 접속할 호스트 이름(SNI)을 찾으려다가, 메시지가 잘려 있으면 처리하지 못하고 연결을 끊는다. 암호에는 문제가 없는데 메시지 크기 때문에 연결이 실패하는 것이다.

실제로 겪은 사례도 있다. Chrome 팀은 2024년 5월 [글](https://blog.google/chromium/advancing-our-amazing-bet-on-asymmetric/)에서 ClientHello가 패킷 두 개로 나뉘면서 데스크톱 TLS 핸드셰이크 지연 시간의 중앙값이 4% 늘었고, 배포 과정에서 여러 TLS 중간 장비 제품에 숨어 있던 이 버그가 드러났다고 밝혔다. 문제가 확인된 제품은 [tldr.fail](https://tldr.fail)에 정리돼 있다. 2023년에 수정된 Vercel을 비롯해 ZScaler, Cisco, Envoy(설정으로 해결), Ingress Nginx(TLS 패스스루 모드), Palo Alto, Broadcom ProxySG, Apache Traffic Server가 올라 있다.

로컬에서 이 상황을 재현했다. 실제 장비가 아니라 버그가 있는 장비의 동작을 흉내 낸 것이다. 클라이언트와 서버 사이에 데이터를 1460바이트씩 20ms 간격으로 나눠 전달하는 구간을 두고, 그 뒤에 Node.js 프록시를 두었다. 이 프록시는 SNI를 실제로 읽지는 않고, 처음 받은 데이터에 ClientHello 레코드 전체가 들어 있는지만 확인해 아니면 연결을 끊는다.

```js
client.once('data', (first) => {
  const recordLen = first.readUInt16BE(3) // TLS 레코드 헤더의 길이 필드
  if (first.length < 5 + recordLen) {
    // ClientHello 레코드가 첫 읽기에 다 들어오지 않으면 끊는다
    client.resetAndDestroy()
    return
  }
  // 실제 장비라면 여기서 SNI를 읽는다. 이 재현에서는 그대로 백엔드로 전달한다
})
```

```text
[proxy] first read 308B holds whole ClientHello -> forward
[proxy] first read 1460B < ClientHello record 1548B -> cannot find SNI, reset
```

X25519만 제시한 ClientHello 레코드는 308바이트라 한 번에 들어와 통과했고, 하이브리드 키 공유를 넣은 레코드는 1548바이트인데 처음 읽은 데이터가 1460바이트뿐이라 연결이 끊겼다(기록의 `cannot find SNI`는 이 상황을 나타내려고 프록시에 넣은 문구다). 이때 X25519만으로 다시 접속하게 만들면 연결은 되지만, 공격자가 첫 연결을 일부러 끊는 것만으로 고전 방식으로 내려 보낼 수 있으므로 우회하지 말고 장비를 고쳐야 한다. Node.js의 `net` 모듈로 SNI 라우팅이나 TLS 패스스루 프록시를 직접 만들었다면, 위 코드처럼 첫 `data` 이벤트만 보고 있지 않은지도 확인할 필요가 있다.

사내 HTTP 프록시를 거쳐 나간다면 `-proxy` 옵션을 붙여 같은 경로로 시험한다.

```sh
# HTTP 프록시(예: 사내 송신 프록시)를 거쳐 나가는 경우
timeout 10 openssl s_client -proxy proxy.internal:3128 \
  -connect api.example.com:443 -servername api.example.com -brief </dev/null
```

`s_client`로 한 번 통과했다고 안심할 수는 없다. 나뉜 패킷이 장비에 거의 동시에 도착해 한 번에 읽히면 버그가 있어도 통과하기 때문이다. tldr.fail도 네트워크 조건에 따라 버그가 가려질 수 있다고 설명하고, 서버를 시험하는 Python 스크립트를 함께 제공한다. `s_client`는 애플리케이션의 프록시 설정이나 신뢰하는 CA까지 재현하지 않으니, 마지막 확인은 실제 코드로 한다. 사내에 TLS를 풀어 검사하는 프록시가 있다면 여기서 보이는 그룹은 프록시까지의 연결이고, 프록시에서 외부 API까지는 프록시의 설정을 따른다.

### 어떤 방식으로 연결됐는지 로그로 남긴다

> **확인할 것**
>
> 지금 쓰는 로그 중 키 교환 그룹이 남는 것이 있는지, 핸드셰이크 실패는 어디에 남는지. nginx는 `log_format`에 `$ssl_curve`가 있는지, ALB는 연결 로그가 켜져 있는지 확인한다
>
> ```sh
> # nginx 최종 설정의 로그 형식에 $ssl_curve(협상된 그룹)가 들어 있는지 찾는다
> sudo nginx -T | grep -n '\$ssl_curve'
> # ALB 연결 로그가 켜져 있는지 확인한다. Value가 "true"면 켜져 있다
> aws elbv2 describe-load-balancer-attributes --load-balancer-arn <로드 밸런서 ARN> \
>   --query "Attributes[?Key=='connection_logs.s3.enabled']"
> ```
>
> **할 것**
>
> 구간마다 그룹을 남기는 필드를 켜고 하이브리드 비율을 보되, 핸드셰이크 실패와 시간 초과는 따로 본다

NSA 권고문의 마지막 단계는 실제 트래픽에서 남아 있는 약한 암호를 탐지하라는 것이다. 웹 서비스에 적용하면, 구간마다 어떤 그룹으로 연결됐는지 로그로 남겨 비율을 보는 일이다.

| 구간              | 확인 방법                                                                                                                                                                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| nginx             | `$ssl_curve`. 하이브리드 그룹 이름은 [1.27.5](https://nginx.org/en/CHANGES)의 수정 이후 제대로 찍힌다. nginx 1.29.7에서 `X25519MLKEM768`로 남는 것을 확인했다                                                                       |
| Cloudflare        | Logpush `http_requests` 데이터셋의 `ClientTLSKeyExchangeGroup` 필드([변경 기록](https://developers.cloudflare.com/changelog/post/2026-08-20-pqc-key-exchange-visibility/))                                                          |
| CloudFront        | 오리진 요청 정책에 `CloudFront-Viewer-TLS-Details` 헤더를 추가하면 `keyExchange` 필드로 오리진에 전달([문서](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-cloudfront-headers.html)). 표준 로그에는 없음 |
| ALB               | 연결 로그(기본 꺼짐)의 `tls_keyexchange` 필드([문서](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-connection-logs.html)). 액세스 로그에는 없음                                                 |
| Node.js 외부 호출 | `tlsSocket.getEphemeralKeyInfo().name`(Node.js 24.19.0, 26.5.0 이상)                                                                                                                                                                |

CloudFront를 쓴다면 오리진의 Node.js 서버에서 `CloudFront-Viewer-TLS-Details` 헤더를 읽어 기존 요청 로그에 붙이는 방법이 가장 간단하다. Node.js 서버의 외부 호출은 연결된 소켓에서 `getEphemeralKeyInfo()`를 부르면 되는데, 하이브리드 그룹의 이름을 돌려주는 기능은 [24.19.0과 26.5.0](https://github.com/nodejs/node/commit/d3ed6c153c7561cb9eaf1593dfe41f33584a7a6a)에 들어갔다. 앞의 런타임 표처럼 Node.js 22는 하이브리드로 연결하면서도 빈 객체를 돌려주므로, 22에서 빈 객체가 나왔다고 고전 방식으로 연결됐다고 판단하면 안 된다.

```js
import tls from 'node:tls'

const socket = tls.connect({
  host: 'yceffort.kr',
  port: 443,
  servername: 'yceffort.kr',
})
socket.once('secureConnect', () => {
  // Node.js 24.19.0 이상: { type: 'TLSGroup', name: 'X25519MLKEM768' }, Node.js 22: {}
  console.log(socket.getEphemeralKeyInfo())
  socket.end()
})
```

비율을 읽을 때는 분모를 확인해야 한다. nginx 로그, Cloudflare 로그, CloudFront 헤더는 요청 단위로 남고 성공한 요청만 남는다. 핸드셰이크 단계에서 끊긴 연결은 이런 HTTP 로그에 아예 남지 않으니, 중간 장비 문제는 하이브리드 비율이 아니라 핸드셰이크 실패 수와 시간 초과로 봐야 한다. ALB 연결 로그는 이와 달리 연결 단위로 남고, 연결에 실패하면 `tls_verify_status`에 `Failed:`로 시작하는 값이 남아 실패 비율도 함께 계산할 수 있다.

## 정리

| 묶음           | 할 일                          | 확인 방법                                         | 조심할 것                                                                                          |
| -------------- | ------------------------------ | ------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 모두가 할 것   | 중요한 호스트 찾기             | Network 탭, 서버의 외부 호출 로그, 빌드 결과물    | 페이지 호스트만 확인하면 거래, 인증 API를 놓친다                                                   |
|                | 하이브리드 연결 확인           | OpenSSL 3.5 이상의 `s_client -tls1_3`             | macOS 기본 `openssl`, `curl`로는 시험할 수 없다. TLS 1.2로 내려가 성공한 것을 지원으로 읽지 않는다 |
|                | Node.js의 OpenSSL 확인         | `node -p process.versions.openssl`이 3.5 이상인지 | Node.js 버전이 아니라 OpenSSL 버전을 본다. 올린 뒤 실제 외부 호출을 시험한다                       |
| 구성별로 할 것 | Vercel, Cloudflare, CloudFront | 오리진 구간                                       | 브라우저 쪽은 기본으로 하이브리드다. CloudFront의 오리진 구간은 바꿀 수 없다                       |
|                | ALB, NLB                       | 리스너의 `SslPolicy`                              | 콘솔 밖에서 정책 없이 만들면 2016년 정책이 기본이다. CNSA2 정책은 하이브리드가 아니다              |
|                | nginx 직접 운영                | `nginx -V`, `nginx -T`                            | Ubuntu 24.04, Debian 12의 배포판 nginx는 쓸 수 없다. 콜론 목록은 하이브리드를 덜 고른다            |
| 필요할 때      | 중간 장비 진단                 | `timeout`을 붙인 `s_client`                       | 고전 방식으로 재시도하는 우회는 하지 않는다                                                        |
|                | 연결 방식 로그                 | `$ssl_curve`, Cloudflare, CloudFront, ALB의 필드  | HTTP 로그에는 성공한 요청만 남는다                                                                 |

인증서는 이번 대응에서 뺐다. 측정한 사이트 27개 호스트는 모두 RSA나 ECDSA 키의 인증서를 썼고, 브라우저가 받아 주는 양자 내성 인증서는 아직 없다. Chrome은 2026년 2월 [보안 블로그](https://blog.google/security/cultivating-a-robust-and-efficient-quantum-safe-https/)에서 Merkle Tree Certificates라는 새 인증서 구조를 2027년에 단계적으로 도입하는 계획을 공개했으니, 인증서 교체는 그 일정에 맞춰 따로 준비하면 된다.

이번 측정에서 하이브리드로 연결된 곳은 모두 CDN이나 대형 플랫폼을 앞단에 둔 호스트였고, 결과는 각 플랫폼이 공개한 기본 동작과 일치했다. 그런 앞단이 확인되지 않은 금융 서비스 호스트에서는 한 곳도 하이브리드를 협상하지 않았다. 웹 개발자가 할 일은 대부분 OpenSSL 버전과 설정 한 줄의 문제라 지금 할 수 있다. 다만 그 한 줄이 실제로 적용됐는지는 페이지 호스트 하나만 확인해서는 알 수 없고, 중요한 데이터가 지나는 호스트마다 확인해야 한다.

[^1]: [aws-cdk `60c35278` `packages/aws-cdk-lib/cx-api/FEATURE_FLAGS.md` L2409-L2417](https://github.com/aws/aws-cdk/blob/60c35278a1add0709f0d59033547549f878f5764/packages/aws-cdk-lib/cx-api/FEATURE_FLAGS.md#L2409-L2417)

[^2]: [OpenSSL `openssl-3.5.0` `ssl/t1_lib.c` L204-L205](https://github.com/openssl/openssl/blob/openssl-3.5.0/ssl/t1_lib.c#L204-L205)

[^3]: [nginx `release-1.29.7` `src/http/modules/ngx_http_ssl_module.c` L724-L725](https://github.com/nginx/nginx/blob/release-1.29.7/src/http/modules/ngx_http_ssl_module.c#L724-L725)

[^4]: [nginx `release-1.29.7` `src/http/modules/ngx_http_ssl_module.c` L904-L906](https://github.com/nginx/nginx/blob/release-1.29.7/src/http/modules/ngx_http_ssl_module.c#L904-L906)에서 `ssl_ecdh_curve`를, [같은 파일 L961-L963](https://github.com/nginx/nginx/blob/release-1.29.7/src/http/modules/ngx_http_ssl_module.c#L961-L963)에서 `ssl_conf_command`를 적용한다
