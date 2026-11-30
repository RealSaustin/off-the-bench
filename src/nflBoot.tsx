import { NflStoreProvider } from './nfl/store'
import NflApp from './nfl/NflApp'

/** Lazy-loaded NFL or CFB shell: the football store and sim engine stay out of the hub and hoops bundles. */
export default function NflBoot() {
  return <NflStoreProvider><NflApp /></NflStoreProvider>
}
