import TagsPage, {tagsMetadata} from '@/components/tags/TagsPage'

export const metadata = tagsMetadata('ko')

export default function Page() {
  return <TagsPage locale="ko" />
}
