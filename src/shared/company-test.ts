import type { Company } from './types'

/** Everything made up in a company's test mode starts with this mark (spec 070 BR-2). */
export const TEST_TAG = '[PRUEBA]'
/** Test notes live under this folder of the company vault (spec 070 BR-2). */
export const TEST_FOLDER = 'Pruebas'

/** Off unless it was turned on (spec 070 BR-1). */
export function isTestMode(company: Pick<Company, 'testMode'> | undefined | null): boolean {
  return company?.testMode === true
}
