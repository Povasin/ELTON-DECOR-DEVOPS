const selectionKey = "elton-decor:checkout-selection"
let activeSelection: Set<string> | null = null

export function saveCheckoutSelection(offerIds: string[]) {
  activeSelection = new Set(offerIds)
  try {
    sessionStorage.setItem(selectionKey, JSON.stringify(offerIds))
  } catch {
    // The selection remains available within this page when tab storage is unavailable.
  }
}

export function readCheckoutSelection(): Set<string> | null {
  if (activeSelection) return activeSelection
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(selectionKey) ?? "null")
    return Array.isArray(stored) ? new Set(stored.filter((value): value is string => typeof value === "string")) : null
  } catch {
    return null
  }
}
