import {mkdir, writeFile} from 'node:fs/promises'
import {join} from 'node:path'

import type {Candidate, CollectOutput, IndexEntry} from './types'

const DESCRIPTION_MAX_CHARS = 300

// 본문은 공백을 접은 한 줄이라 그대로 두면 Read 도구가 긴 줄을 자른다.
function wrap(text: string, width = 400): string {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    if (line && line.length + word.length + 1 > width) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(line)
  return lines.join('\n')
}

function toEntry(c: Candidate, index: number): IndexEntry {
  const {content, contentSource: _, continuation, ...rest} = c
  return {
    ...rest,
    id: String(index + 1).padStart(3, '0'),
    description: rest.description.slice(0, DESCRIPTION_MAX_CHARS),
    chars: content.length,
    ...(continuation ? {truncated: true as const} : {}),
  }
}

export async function writeCandidates(
  outDir: string,
  candidates: Candidate[],
  metadata: Omit<CollectOutput, 'candidates'>,
): Promise<void> {
  const articlesDir = join(outDir, 'articles')
  const entries = candidates.map(toEntry)
  const output: CollectOutput = {...metadata, candidates: entries}
  await mkdir(articlesDir, {recursive: true})
  await writeFile(
    join(outDir, 'index.json'),
    `${JSON.stringify(output, null, 2)}\n`,
    'utf8',
  )
  await Promise.all(
    candidates.flatMap((c, i) => {
      const {id} = entries[i]!
      const preview = writeFile(
        join(articlesDir, `${id}.txt`),
        `${c.title}\n${c.url}\n\n${wrap(c.content)}\n`,
        'utf8',
      )
      if (!c.continuation) return [preview]
      return [
        preview,
        writeFile(
          join(articlesDir, `${id}.more.txt`),
          `${wrap(c.continuation)}\n`,
          'utf8',
        ),
      ]
    }),
  )
}
