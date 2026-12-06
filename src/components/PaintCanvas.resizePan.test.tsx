import { createRef } from 'react'
import { act, fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Point } from '../core/geometry'
import type { LayerInfo } from '../core/layers'
import { BLACK, WHITE } from '../core/color'
import { PaintCanvas } from './PaintCanvas'
import type { PaintCanvasHandle } from './PaintCanvas'

const SIZE = 20
const ZOOM = 2
const START_PAN = { x: 10, y: -6 }
/** How far past the frame edge a handle reaches, so where the pointer grabs it (index.css). */
const POKE = 4
/** The frame's top-left on screen, so the handles' screen points can be given absolute values. */
const FRAME = { x: 100, y: 50 }

/**
 * A 20 × 20 image at zoom 2. The workspace centres the image and shifts it by
 * `pan`, so its on-screen edges, relative to the workspace centre, follow from
 * the pan and the size alone.
 */
function setup() {
  const ref = createRef<PaintCanvasHandle>()
  const onPanChange = vi.fn<(pan: Point) => void>()
  const onLayersChange = vi.fn<(layers: LayerInfo[], active: number) => void>()
  let pan = START_PAN
  const element = () => (
    <PaintCanvas
      ref={ref}
      initialWidth={SIZE}
      initialHeight={SIZE}
      tool="pencil"
      primary={BLACK}
      secondary={WHITE}
      brushSize={1}
      shapeFill="outline"
      zoom={ZOOM}
      pan={pan}
      showGrid={false}
      onHistoryChange={vi.fn()}
      onCursorMove={vi.fn()}
      onPickColor={vi.fn()}
      onSizeChange={vi.fn()}
      transparentSelection={false}
      onPanChange={onPanChange}
      onLayersChange={onLayersChange}
    />
  )
  const { container, rerender } = render(element())
  const frame = container.querySelector<HTMLElement>('.canvas-frame')
  if (!frame) throw new Error('frame not rendered')
  // The image's box on screen when the drag starts.
  frame.getBoundingClientRect = () =>
    ({
      x: FRAME.x,
      y: FRAME.y,
      left: FRAME.x,
      top: FRAME.y,
      right: FRAME.x + SIZE * ZOOM,
      bottom: FRAME.y + SIZE * ZOOM,
      width: SIZE * ZOOM,
      height: SIZE * ZOOM,
      toJSON: () => ({}),
    }) as DOMRect

  /** The image's on-screen edges relative to the workspace centre. */
  const edges = () => {
    const size = ref.current?.getSize() ?? { width: 0, height: 0 }
    const current = onPanChange.mock.calls.at(-1)?.[0] ?? pan
    const halfWidth = (size.width * ZOOM) / 2
    const halfHeight = (size.height * ZOOM) / 2
    return {
      left: current.x - halfWidth,
      right: current.x + halfWidth,
      top: current.y - halfHeight,
      bottom: current.y + halfHeight,
    }
  }

  /** The screen point in the middle of handle `id`, where a press grabs it. */
  const grab = (id: string): [number, number] => [
    FRAME.x + (id.includes('w') ? -POKE : id.includes('e') ? SIZE * ZOOM + POKE : (SIZE * ZOOM) / 2),
    FRAME.y + (id.includes('n') ? -POKE : id.includes('s') ? SIZE * ZOOM + POKE : (SIZE * ZOOM) / 2),
  ]

  /**
   * Presses the middle of handle `id` and drags it by screen-pixel offsets from that
   * press, feeding each reported pan back in like the app does. The canvas border
   * follows the pointer from the grab, so the offsets are all that matters.
   */
  const drag = (id: string, ...offsets: [number, number][]) => {
    const handle = container.querySelector<HTMLElement>(`.canvas-resize-handle-${id}`)
    if (!handle) throw new Error(`no ${id} handle`)
    handle.setPointerCapture = vi.fn()
    const from = grab(id)
    const at = (offset: [number, number]) => ({
      pointerId: 7,
      clientX: from[0] + offset[0],
      clientY: from[1] + offset[1],
    })
    fireEvent.pointerDown(handle, { button: 0, ...at([0, 0]) })
    for (const offset of offsets) {
      fireEvent.pointerMove(handle, at(offset))
      const reported = onPanChange.mock.calls.at(-1)?.[0]
      if (reported) {
        pan = reported
        rerender(element())
      }
    }
    fireEvent.pointerUp(handle, at(offsets.at(-1) ?? [0, 0]))
  }

  /** Opens a resize drag whose moves can be inspected one at a time. */
  const resize = (id: string) => {
    const handle = container.querySelector<HTMLElement>(`.canvas-resize-handle-${id}`)
    if (!handle) throw new Error(`no ${id} handle`)
    handle.setPointerCapture = vi.fn()
    const from = grab(id)
    const at = (offset: [number, number]) => ({
      pointerId: 7,
      clientX: from[0] + offset[0],
      clientY: from[1] + offset[1],
    })
    fireEvent.pointerDown(handle, { button: 0, ...at([0, 0]) })
    const step = (offset: [number, number]) => {
      fireEvent.pointerMove(handle, at(offset))
      const reported = onPanChange.mock.calls.at(-1)?.[0]
      if (reported) {
        pan = reported
        rerender(element())
      }
    }
    return { move: step, up: (offset: [number, number]) => fireEvent.pointerUp(handle, at(offset)) }
  }
  return { ref, edges, drag, resize, onPanChange, onLayersChange }
}

// The image's edges, relative to the centre of the workspace: at the start the frame
// spans x 100..140 and y 50..90 on screen, and its centre sits at `pan` from the
// workspace centre, so `edges()` is that centre less and plus half the image's size.
describe('PaintCanvas canvas resize handles keep the opposite edge in place', () => {
  it.each<[string, [number, number], 'left' | 'right' | 'top' | 'bottom', 'left' | 'right' | 'top' | 'bottom']>([
    ['e', [20, 0], 'left', 'right'],
    ['w', [-20, 0], 'right', 'left'],
    ['s', [0, 20], 'top', 'bottom'],
    ['n', [0, -20], 'bottom', 'top'],
  ])('%s handle', (id, offset, pinned, moved) => {
    const { ref, edges, drag } = setup()
    const before = edges()
    drag(id, offset)
    const after = edges()
    expect(ref.current?.getSize()).not.toEqual({ width: SIZE, height: SIZE })
    expect(after[pinned]).toBe(before[pinned])
    // The dragged edge moved by 20 screen pixels (10 image pixels at zoom 2).
    expect(Math.abs(after[moved] - before[moved])).toBe(20)
  })

  it.each<[string, [number, number], ('left' | 'right' | 'top' | 'bottom')[]]>([
    ['se', [20, 20], ['left', 'top']],
    ['nw', [-20, -20], ['right', 'bottom']],
    ['ne', [20, -20], ['left', 'bottom']],
    ['sw', [-20, 20], ['right', 'top']],
  ])('%s corner', (id, offset, pinned) => {
    const { ref, edges, drag } = setup()
    const before = edges()
    drag(id, offset)
    expect(ref.current?.getSize()).toEqual({ width: 30, height: 30 })
    const after = edges()
    for (const edge of pinned) expect(after[edge]).toBe(before[edge])
  })

  it('leaves the cross axis alone for a side handle', () => {
    const { drag, onPanChange } = setup()
    drag('e', [20, 0])
    expect(onPanChange).toHaveBeenLastCalledWith({ x: START_PAN.x + 20 / 2, y: START_PAN.y })
  })

  it('keeps the edge pinned through a drag that grows and then shrinks', () => {
    const { ref, edges, drag } = setup()
    const before = edges()
    drag('w', [-20, 0], [-40, 0], [20, 0])
    expect(ref.current?.getSize()).toEqual({ width: 10, height: SIZE })
    expect(edges().right).toBe(before.right)
    expect(edges().left).toBe(before.left + 20)
  })

  it('keeps the edge pinned when the size is clamped to one pixel', () => {
    const { ref, edges, drag } = setup()
    const before = edges()
    drag('n', [0, 400])
    expect(ref.current?.getSize()).toEqual({ width: SIZE, height: 1 })
    expect(edges().bottom).toBe(before.bottom)
  })
})

describe('PaintCanvas canvas resize publishes layer thumbnails', () => {
  it('does not rebuild layer thumbnails on every resize move', () => {
    const { ref, resize, onLayersChange } = setup()
    act(() => ref.current?.addLayer())
    const drag = resize('e')
    drag.move([10, 0])
    drag.move([20, 0])
    const afterTwoMoves = onLayersChange.mock.calls.length
    drag.move([30, 0])
    drag.move([40, 0])
    drag.move([50, 0])
    expect(onLayersChange.mock.calls.length).toBe(afterTwoMoves)
  })

  it('rebuilds the layer thumbnails once the resize ends, at the final size', () => {
    const { ref, resize, onLayersChange } = setup()
    act(() => ref.current?.addLayer())
    const drag = resize('e')
    drag.move([10, 0])
    drag.move([20, 0])
    // No move publishes the resized stack: the last published thumbnails still
    // show the pre-drag size.
    const beforeUp = onLayersChange.mock.calls.at(-1)?.[0] ?? []
    expect(beforeUp.map((layer) => layer.thumbnail.width)).toEqual([SIZE, SIZE])
    const during = onLayersChange.mock.calls.length
    drag.up([20, 0])
    expect(onLayersChange.mock.calls.length).toBeGreaterThan(during)
    expect(ref.current?.getSize()).toEqual({ width: 30, height: SIZE })
    const published = onLayersChange.mock.calls.at(-1)?.[0] ?? []
    expect(published.map((layer) => layer.thumbnail.width)).toEqual([30, 30])
  })
})
