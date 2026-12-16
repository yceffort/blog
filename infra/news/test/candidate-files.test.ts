import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {expect, it} from 'vitest'

import {writeCandidates} from '../src/candidate-files'
import type {Candidate} from '../src/types'

it('잘린 글만 표시하고 이어지는 근거는 별도 파일에 저장한다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'news-candidates-'))
  const complete: Candidate = {
    title: '완전한 글',
    url: 'https://example.com/full',
    description: '',
    source: 'test',
    sourceKind: 'rss',
    publishedAt: '2026-12-05T00:00:00Z',
    origin: 'example.com',
    via: null,
    content: '완전한 본문',
    contentSource: 'readability',
  }
  const truncated: Candidate = {
    ...complete,
    title: '잘린 글',
    url: 'https://example.com/truncated',
    content: 'Practice scores rose 48%.',
    continuation:
      'Practice scores rose 48%. On the unaided exam, scores fell 17%.',
  }

  try {
    await writeCandidates(dir, [complete, truncated], {
      generatedAt: complete.publishedAt,
      reports: [],
      droppedForExtraction: [],
    })

    const index = await readFile(join(dir, 'index.json'), 'utf8')
    const entries = JSON.parse(index).candidates
    expect(entries[0]).not.toHaveProperty('truncated')
    expect(entries[1]).toMatchObject({id: '002', truncated: true})
    expect(index).not.toContain('continuation')
    expect(index).not.toContain('17%')

    const articles = join(dir, 'articles')
    expect((await readdir(articles)).toSorted()).toEqual([
      '001.txt',
      '002.more.txt',
      '002.txt',
    ])
    expect(await readFile(join(articles, '002.txt'), 'utf8')).not.toContain(
      '17%',
    )
    expect(await readFile(join(articles, '002.more.txt'), 'utf8')).toContain(
      '17%',
    )
  } finally {
    await rm(dir, {recursive: true, force: true})
  }
})
