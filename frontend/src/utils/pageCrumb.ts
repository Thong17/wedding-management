import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * How many mounted pages draw the current breadcrumb themselves. Such a page teleports its title
 * into `#crumb-current` and its buttons into `#crumb-actions` (both in AppBreadcrumbs).
 */
export const ownedCrumbs = ref(0)

export function useOwnCrumb() {
  onMounted(() => ownedCrumbs.value++)
  onBeforeUnmount(() => ownedCrumbs.value--)
}
