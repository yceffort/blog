---
name: research-slides
description: 이 저장소의 research 사이트에 frontend-slides 스타일의 HTML 발표 자료와 발표자 대본을 만들거나 기존 HTML 발표 자료를 공통 뷰어에 연결한다. 기존 Marp Markdown 수정과 다른 사이트의 독립 HTML 제작에는 쓰지 않는다.
---

# research HTML 발표 자료

사용자가 frontend-slides를 지정하면 해당 스킬의 디자인 지침을 함께 따른다. 이 저장소에서는 화면 구성만 덱에 넣는다. 공통 뷰어가 장 이동, 전환, 발표자 창, 검색, 오버뷰, 드로잉, QR과 오프라인 저장을 처리한다.

## 제작 순서

1. 저장소 루트에서 `pnpm --filter research deck init <slug>`로 새 초안을 만든다. 기존 자료라면 초기화를 생략한다. 영문, 숫자, 하이픈, 밑줄로 이름을 정하고 Marp 자료와 이름을 공유하지 않는다.
2. `apps/research/research/<slug>.html`에 본문과 스타일을 작성한다. 기존 독립 HTML을 가져올 때도 이 경로를 사용한다. `public/decks`는 기존 독립 자료용 경로다.
3. `apps/research/notes/<slug>-script.md`에 장별 대본을 작성한다. 대본을 쓰지 않는 경우 이 파일을 생략할 수 있다. 요청받은 대본을 없애거나 빈 문구로 검사를 우회하지 않는다.
4. `pnpm --filter research deck check <slug>`로 제목, 장 수와 대본 순서가 맞는지 점검한다. 개발 서버는 `pnpm dev:research`로 실행한다. 발표 주소는 `/decks/<slug>#1`, 공통 뷰어 원본 주소는 `/slides/<slug>#1`이다. 발표자 창은 `P`로 연다. 배포 전에는 `pnpm build:research`와 `pnpm lint`를 실행한다.

## 작성 규칙

- 문서에 `<title>`을 넣는다. `<meta name="research-status" content="draft">`가 기본이다. 개발 서버에서만 열리는 초안은 `draft`, 주소로 공유하면서 운영 목록과 피드에서 제외할 때는 `unlisted`, 목록에 공개할 때는 `published`를 쓴다. 사용자가 지정한 공개 범위를 유지한다. 공개된 자료의 발표자 노트도 URL로 읽을 수 있다.
- 메타데이터는 `description`, `date`(YYYY-MM-DD), `keywords`(쉼표 구분) 메타 태그에 넣는다.
- 각 장은 `<section class="slide" aria-label="1. 발표 제목">`처럼 만든다. 1920×1080 고정 화면에서 한 장씩 렌더링한다. 장을 중첩하지 않는다. `hidden-slide` 클래스를 붙이면 공통 뷰어의 숨김 장으로 처리된다.
- CSS는 문서의 `<style>` 안에 넣는다. `@font-face`와 이미지에는 `/fonts/...`처럼 사이트 루트 기준 경로를 쓴다. `@import`, 외부 스타일시트, 장 내부 실행 코드와 iframe은 지원하지 않는다. 각 장 안에 필요한 SVG 정의를 넣는다. 텍스트 검색을 위해 제목과 본문은 실제 텍스트로 작성한다.
- 공통 도구가 각 장에 `active visible`을 설정한다. CSS 애니메이션은 이에 맞춘다. 문서 바깥의 메뉴나 스크립트에 의존하지 않는다. 별도의 단축키나 하단 목차를 추가하지 않는다.
- 대본의 각 장은 `### 1. 발표 제목`처럼 번호와 제목을 HTML의 `aria-label`에 맞춘다. 다음 제목 전까지의 본문이 발표자 노트다. 진행표와 부록은 `##`로 분리한다.

실제 예시는 [쿠버네티스 덱](../../../apps/research/research/k8s-for-frontend-90.html)과 [대본](../../../apps/research/notes/k8s-for-frontend-90-script.md)에 있다. 변환 규칙을 변경할 때는 `pnpm --filter research test:deck`도 실행한다.
