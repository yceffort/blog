// Vercel Cron이 매주 월요일 00:30 UTC(09:30 KST)에 부른다. news-weekly는 지난주 월요일부터 일요일까지의 일간 호를 묶는다.
// GitHub Actions 예약 실행은 부하가 몰리면 늦거나 빠져서, 여기서 news-weekly를 workflow_dispatch로 시작한다.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response(null, {status: 401})
  }
  const response = await fetch(
    'https://api.github.com/repos/yceffort/blog/actions/workflows/news-weekly.yml/dispatches',
    {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({ref: 'main'}),
    },
  )
  if (!response.ok) {
    // eslint-disable-next-line no-console
    console.error(
      '[cron/news-weekly] dispatch failed:',
      response.status,
      await response.text(),
    )
    return new Response(null, {status: 502})
  }
  return new Response(null, {status: 204})
}
