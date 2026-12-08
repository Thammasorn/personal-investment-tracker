'use client'
/** Shared dnd-kit setup of the database views: pointer (small distance so clicks stay clicks) + touch + keyboard. */
import { type DndContextProps, KeyboardSensor, PointerSensor, TouchSensor, type UniqueIdentifier, useSensor, useSensors } from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import type { DbT } from './messages'

// module constants: useSensor memoises on the options object
const POINTER_OPTIONS = { activationConstraint: { distance: 4 } }
const TOUCH_OPTIONS = { activationConstraint: { delay: 250, tolerance: 6 } }
const KEYBOARD_OPTIONS = { coordinateGetter: sortableKeyboardCoordinates }

export function useDbSensors() {
  return useSensors(useSensor(PointerSensor, POINTER_OPTIONS), useSensor(TouchSensor, TOUCH_OPTIONS), useSensor(KeyboardSensor, KEYBOARD_OPTIONS))
}

/** Pointer only — for items whose keys belong to another widget (tabs); they offer a menu alternative. */
export function usePointerSensors() {
  return useSensors(useSensor(PointerSensor, POINTER_OPTIONS), useSensor(TouchSensor, TOUCH_OPTIONS))
}

/** Localised instructions / announcements; `nameOf` turns a draggable id into what is read out. */
export function dndAccessibility(t: DbT['dnd'], nameOf: (id: UniqueIdentifier) => string): DndContextProps['accessibility'] {
  return {
    screenReaderInstructions: { draggable: t.instructions },
    announcements: {
      onDragStart: ({ active }) => t.start(nameOf(active.id)),
      onDragOver: ({ active, over }) => (over ? t.over(nameOf(active.id), nameOf(over.id)) : undefined),
      onDragEnd: ({ active }) => t.end(nameOf(active.id)),
      onDragCancel: ({ active }) => t.cancel(nameOf(active.id)),
    },
  }
}

/** Restricts a drag to the horizontal axis (column / tab reorder) — instead of @dnd-kit/modifiers. */
export const horizontalOnly: NonNullable<DndContextProps['modifiers']>[number] = ({ transform }) => ({ ...transform, y: 0 })
/** Restricts a drag to the vertical axis (row reorder). */
export const verticalOnly: NonNullable<DndContextProps['modifiers']>[number] = ({ transform }) => ({ ...transform, x: 0 })
