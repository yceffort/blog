---
name: publish-post
description: '블로그 초안을 발행할 준비를 한다. 영문 번역, 태그, unDraw 썸네일을 만들고 결과를 사용자에게 확인받은 뒤 `published: true`로 바꿔 커밋한다. 사용자가 "배포 준비", "발행 준비", "/publish-post"로 요청할 때 사용.'
argument-hint: <apps/blog/posts/YYYY/MM/slug.md>
---

# 블로그 글 발행 준비

대상: `$ARGUMENTS`. 비어 있으면 `published: false`인 글 중 가장 최근 수정된 것을 후보로 제시하고 사용자에게 확인받는다.

순서가 중요하다. 영문본을 먼저 만들어야 태그와 썸네일 스크립트가 영문본에도 같은 값을 쓴다.

## 1. 사전 점검

- frontmatter 필수 필드(`title`, `tags`, `published`, `date`, `description`)를 확인한다.
- `node ~/.claude/skills/my-writing/scan.mjs <파일>`에서 1(즉시 수정)과 2(축자 번역)가 0건인지 확인한다. 0건이 아니면 발행 준비를 멈추고 사용자에게 알린다.
- em dash(—), en dash(–), 가운뎃점(·)이 본문에 없는지 `grep`으로 확인한다.
- 본문의 코드 링크가 커밋 해시에 고정돼 있으면, 그 커밋이 `origin/main`에 있는지 `git merge-base --is-ancestor`로 확인한다.

## 2. 영문 번역 (`{slug}.en.md`)

이미 있으면 한국어본과 달라진 부분만 반영한다. 새로 만들 때 규칙:

- frontmatter는 `title`, `description`만 번역하고 `tags`, `date`, `published`, `series`, `seriesOrder`, `art`는 한국어본과 같게 둔다.
- 다른 글과 시리즈로 가는 링크는 영문본이 있으면 `/en/...`으로 바꾼다. 제목 앵커(`#...`)도 영문본의 제목에 맞춘다. 영문본이 없으면 한국어 경로를 그대로 둔다. `check-markdown.mjs`가 어긋난 링크를 오류로 막는다.
- 이미지 경로, 각주 번호와 링크는 그대로 둔다. 코드 블록은 번역하지 않는다.
- 이미지 alt, 표, mermaid 라벨, 각주 설명은 번역한다.
- 영문본에도 em dash, en dash(범위는 `122-128ms`처럼 하이픈), 가운뎃점을 쓰지 않는다.
- 각주 수가 한국어본과 같은지 확인한다.

기존 영문본(`apps/blog/posts/2026/09/*.en.md`)의 문체를 참고한다. 직역보다 자연스러운 영어를 우선하되 주장과 수치는 바꾸지 않는다.

## 3. 태그

```bash
node apps/blog/scripts/retag-posts.mjs <파일> --apply
```

`tag-vocabulary.json` 어휘 안에서 Jev가 고르고 영문본에도 같은 태그를 쓴다. 먼저 `--apply` 없이 미리보기를 보여 줘도 된다. 어휘에 맞는 태그가 없다고 나오면 `propose-tags.mjs`로 제안받아 사용자와 정한다.

## 4. 썸네일 (unDraw)

일러스트는 직접 고른다. 스크립트의 자동 선택은 Anthropic API를 호출하므로 쓰지 않는다.

1. 카탈로그(`packages/shared/node_modules/undraw-svg/svgs`)의 파일 이름에서 글의 소재에 맞는 후보를 3\~4개 찾는다. 올해 글에서 이미 쓴 이름은 뺀다(`grep -rh "undraw:" apps/blog/posts/<연도>`).
2. 후보 SVG를 png로 바꿔 직접 열어 보고 하나를 고른다(`sharp(svg).png().toFile(...)`).
3. 한국어본과 영문본 frontmatter에 `art:\n  undraw: <이름>`을 넣는다.
4. 아래 명령으로 webp를 만든다.

```bash
node apps/blog/scripts/generate-undraw-thumbnail.mjs <파일>
```

`art.undraw`가 이미 있으면 스크립트는 API를 호출하지 않고 그 그림으로 `apps/blog/public/thumbnails/{year}/{month}/{slug}.webp`만 만든다(출력에 `to pick 0`). `--force`는 적어 둔 이름을 무시하고 API로 다시 고르므로 쓰지 않는다.

- 만든 webp를 png로 바꿔 직접 열어 보고 확인한다(`sharp(webp).png().toFile(...)`).
- 사람이 들어간 그림도 써도 된다(2026-11-14 확인).
- 고른 이름과 나머지 후보는 6번 확인 단계에서 사용자에게 보여 준다.

## 5. 검증

- 커밋 훅과 같은 검사를 돌린다: `npx lefthook run pre-commit --file <한국어본> --file <영문본>`.
- dev 서버가 떠 있으면 `http://localhost:3000/<경로>`와 `/en/<경로>`가 200인지 확인한다.

## 6. 사용자 확인 (필수)

아래를 한 번에 보여 주고 AskUserQuestion으로 발행 여부를 묻는다. 확인 없이 `published: true`로 바꾸지 않는다.

- 태그(기존 → 새), 썸네일 이름과 이미지(Read로 보여 줌)
- 영문 title, description
- 점검 결과(스캔, 린트)와 확인하지 못한 것

## 7. 발행

승인받으면 한국어본과 영문본 모두 `published: true`로 바꾸고 `date`를 발행 시각(`date "+%Y-%m-%d %H:%M:00"`)으로 바꾼다. 두 파일의 `date`는 같아야 한다. 글, 영문본, 썸네일, `apps/blog/data/tag-scores.json`을 한 커밋으로 묶는다(메시지 예: `📝 Publish <slug>`). **푸시는 사용자가 따로 요청할 때만 한다.**

푸시하면 `.github/workflows/notify-push.yaml`이 `published: false → true` 전환을 감지해 구독자에게 웹 푸시를 보낸다. 한 번 나가면 되돌릴 수 없으니 푸시 전에 이 점을 사용자에게 알린다. 발송이 실패하면 `gh workflow run notify-push.yaml -f files=<경로>`로 수동 발송한다.
