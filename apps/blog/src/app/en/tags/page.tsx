import TagsPage, {tagsMetadata} from '@/components/tags/TagsPage'

export const metadata = tagsMetadata('en')

export default function Page() {
  return <TagsPage locale="en" />
}
