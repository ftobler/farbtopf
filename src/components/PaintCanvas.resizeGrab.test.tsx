// The canvas resize handles follow the pointer from the spot they were grabbed at.
// Pressing one must not snap the canvas border to the cursor, which sits in the middle
// of a handle that pokes past the border: that jump makes fine adjustments impossible.

import { createRef } from 'react'
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Point } from '../core/geometry'
import { BLACK, WHITE } from '../core/color'
import { PaintCanvas } from './PaintCanvas'
import type { PaintCanvasHandle } from './PaintCanvas'

const SIZE = 20
/** How far past the frame edge a handle reaches, and so where its middle sits (index.css). */
const POKE = 4

/** Which side of the frame each handle sits on: -1 past the near edge, 1 the far one, 0 centred. */
const SIDE: Record<string, Point> = {
  nw: { x: -1, y: -1 },
  n: { x: 0, y: -1 },
  ne: { x: 1, y: -1 },
  e: { x: 1, y: 0 },
  se: { x: 1, y: 1 },
  s: { x: 0, y: 1 },
  sw: { x: -1, y: 1 },
  w: { x: -1, y: 0 },
}

function setup(zoom = 1) {
  const ref = createRef<PaintCanvasHandle>()
  const onSizeChange = vi.fn<(width: number, height: number) => void>()
  const onHistoryChange = vi.fn<(canUndo: boolean, canRedo: boolean) => void>()
  const { container } = render(
    <PaintCanvas
      ref={ref}
      initialWidth={SIZE}
      initialHeight={SIZE}
      tool="pencil"
      primary={BLACK}
      secondary={WHITE}
      brushSize={1}
      shapeFill="outline"
      zoom={zoom}
      pan={{ x: 0, y: 0 }}
      showGrid={false}
      onHistoryChange={onHistoryChange}
      onCursorMove={vi.fn()}
      onPickColor={vi.fn()}
      onSizeChange={onSizeChange}
      transparentSelection={false}
    />,
  )
  // The drag is measured from the press and the handle's own size, so the frame's
  // place on screen plays no part and does not need mocking.
  const edge = SIZE * zoom

  /** The screen point in the middle of handle `id`, where a press grabs it. */
  const grab = (id: string): Point => ({
    x: SIDE[id].x === 0 ? edge / 2 : SIDE[id].x < 0 ? -POKE : edge + POKE,
    y: SIDE[id].y === 0 ? edge / 2 : SIDE[id].y < 0 ? -POKE : edge + POKE,
  })

  /** Presses the middle of handle `id`; each move is given as a screen-pixel offset from that press. */
  const grabHandle = (id: string) => {
    const handle = container.querySelector<HTMLElement>(`.canvas-resize-handle-${id}`)
    if (!handle) throw new Error(`no ${id} handle`)
    handle.setPointerCapture = vi.fn()
    const from = grab(id)
    const at = (offset: Partial<Point>) => ({
      pointerId: 7,
      clientX: from.x + (offset.x ?? 0),
      clientY: from.y + (offset.y ?? 0),
    })
    fireEvent.pointerDown(handle, { button: 0, pointerId: 7, clientX: from.x, clientY: from.y })
    return {
      move: (offset: Partial<Point>) => fireEvent.pointerMove(handle, at(offset)),
      up: (offset: Partial<Point> = {}) => fireEvent.pointerUp(handle, at(offset)),
    }
  }

  /** Presses the middle of handle `id` and drags it through `moves`, in screen pixels. */
  const drag = (id: string, ...moves: Partial<Point>[]) => {
    const handle = grabHandle(id)
    for (const move of moves) handle.move(move)
    handle.up(moves.at(-1))
  }

  const size = () => ref.current?.getSize()

  return { drag, grab, grabHandle, size, onSizeChange, onHistoryChange }
}

describe('PaintCanvas canvas resize handles grab without jumping', () => {
  it('leaves the canvas alone when a handle is pressed and released without moving', () => {
    const { drag, size, onSizeChange } = setup()
    drag('e')
    expect(size()).toEqual({ width: SIZE, height: SIZE })
    expect(onSizeChange).not.toHaveBeenCalled()
  })

  it('records no undo step for a grab that never moves the border', () => {
    const { drag, size, onHistoryChange } = setup()
    // Pressed and moved to the spot it already holds: the pointer is POKE pixels from
    // the border, but the border does not follow it there.
    drag('w', { x: 0, y: 0 })
    expect(size()).toEqual({ width: SIZE, height: SIZE })
    expect(onHistoryChange).not.toHaveBeenCalled()
  })

  it.each(['e', 'w', 's', 'n', 'se', 'nw', 'ne', 'sw'] as const)('moves the %s handle one screen pixel', (id) => {
    const { drag, size } = setup()
    // Grabbed at its middle and moved a pixel, the border moves a pixel, even though
    // the cursor is POKE pixels away from that border.
    drag(id, SIDE[id])
    expect(size()).toEqual({ width: SIZE + Math.abs(SIDE[id].x), height: SIZE + Math.abs(SIDE[id].y) })
  })

  it('tracks the pointer over a longer drag', () => {
    const { drag, size } = setup()
    drag('e', { x: 5, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 3 })
    // Every move is measured from the grab, so the border never drifts.
    expect(size()).toEqual({ width: SIZE + 12, height: SIZE })
  })

  it('counts whole image pixels at a zoom above one', () => {
    const { grabHandle, size } = setup(2)
    const handle = grabHandle('e')
    handle.move({ x: 4, y: 0 })
    expect(size()).toEqual({ width: SIZE + 2, height: SIZE })
    handle.move({ x: 2, y: 0 })
    expect(size()).toEqual({ width: SIZE + 1, height: SIZE })
    handle.up({ x: 2, y: 0 })
  })

  it('measures every move from the grab, not from the previous one', () => {
    const { grabHandle, size } = setup(2)
    const handle = grabHandle('e')
    // One screen pixel is half an image pixel at zoom 2, so the two moves together are
    // two screen pixels, that is one image pixel: the rounding is not added up.
    handle.move({ x: 1, y: 0 })
    handle.move({ x: 2, y: 0 })
    expect(size()).toEqual({ width: SIZE + 1, height: SIZE })
    handle.up({ x: 2, y: 0 })
  })

  it('shrinks to one pixel from a grab at the middle of the handle', () => {
    const { drag, size } = setup()
    // Pressed at the handle's middle, so the pointer starts POKE pixels past the border.
    drag('e', { x: -(SIZE + POKE) })
    expect(size()).toEqual({ width: 1, height: SIZE })
  })
})
