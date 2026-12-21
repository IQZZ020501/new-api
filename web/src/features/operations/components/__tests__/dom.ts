/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { after } from 'node:test'

import { Window } from 'happy-dom'

export function installOperationsDOM() {
  const dom = new Window()
  // Base UI inspects active animations when opening the command palette.
  if (!('getAnimations' in dom.Element.prototype)) {
    Object.defineProperty(dom.Element.prototype, 'getAnimations', {
      configurable: true,
      value: () => [],
    })
    after(() => {
      Reflect.deleteProperty(dom.Element.prototype, 'getAnimations')
    })
  }
  const original = Object.getOwnPropertyDescriptors(globalThis)
  const globals = {
    ...Object.fromEntries(
      [
        'window',
        'document',
        'navigator',
        'HTMLElement',
        'HTMLInputElement',
        'SVGElement',
        'Node',
        'Element',
        'Event',
        'CustomEvent',
        'MutationObserver',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'getComputedStyle',
        'localStorage',
        'ResizeObserver',
        'KeyboardEvent',
        'NodeFilter',
        'HTMLButtonElement',
      ].map((key) => [key, Reflect.get(dom, key)])
    ),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }
  after(() => {
    dom.close()
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key])
      else Reflect.deleteProperty(globalThis, key)
    }
  })
}
