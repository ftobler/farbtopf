import { describe, expect, it } from 'vitest'
import css from '../index.css?raw'

/** The declarations of the rule whose selector list is exactly `selector`, comments dropped. */
function declarations(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(css)
  if (!match) throw new Error(`no rule for ${selector}`)
  return match[1].replace(/\/\*[\s\S]*?\*\//g, '')
}

/**
 * A selection is marked by a dashed frame alone. A solid line along the selection's
 * edge reads as geometry drawn into the image, which is what the frame must never
 * look like. So the frame is MS Paint's marching ants held still: a 1px line of
 * alternating dark and light dashes on each of the four edges, visible against light
 * and dark pixels alike and animated nowhere.
 */
describe('selection frame', () => {
  it('draws no solid line and no outline', () => {
    const frame = declarations('.selection-overlay')
    expect(frame).not.toMatch(/solid/)
    expect(frame).not.toMatch(/(^|;|\s)outline:/)
  })

  it('draws every one of the four edges as dashes', () => {
    const frame = declarations('.selection-overlay')
    expect(frame.match(/repeating-linear-gradient/g)?.length).toBe(4)
    expect(frame.match(/var\(--selection-ant-dark\)/g)?.length).toBe(4)
    expect(frame.match(/var\(--selection-ant-light\)/g)?.length).toBe(4)
  })

  it('keeps the dash colours fixed, whatever the theme', () => {
    expect(declarations(':root')).toMatch(/--selection-ant-dark:\s*rgba\(0, 0, 0,[^)]*\);/)
    expect(declarations(':root')).toMatch(/--selection-ant-light:\s*rgba\(255, 255, 255,[^)]*\);/)
    expect(declarations('[data-theme="dark"]')).not.toMatch(/--selection-ant/)
  })

  it('dashes the stem to the rotate handle too, which also lies over the image', () => {
    const stem = declarations('.selection-rotate-line')
    expect(stem).toMatch(/(^|;|\s)border-left:\s*1px dashed var\(--accent\);/)
    expect(stem).not.toMatch(/solid/)
  })
})
