// @ts-check
/** @template T
 * @param {string} action
 * @param {Record<string, unknown>} [payload]
 * @returns {Promise<T>}
 */
export function crAPI(action, payload = {}) {
  return workAPI('creative', {...payload, action});
}

/** @param {string} kind */
export const crRead = kind => crAPI('read', {kind});
