import type { WorkItem } from './types'
import { t } from '../renderer/src/strings/t'

// The one step of an item that changes only tests, run by a checker in place of the flow's skills.
export const TESTS_ONLY_STEP = 'tests-only'

// Older built items identify the built-in check only by its single step.
export function isTestsOnly(item: WorkItem): boolean {
  return (
    item.testsOnly ??
    (item.state !== 'building' &&
      item.steps.length === 1 &&
      item.steps[0].skill === TESTS_ONLY_STEP)
  )
}

export function stepName(item: WorkItem, step: string): string {
  return isTestsOnly(item) ? t('work.panel.testsOnlyStep') : step
}
