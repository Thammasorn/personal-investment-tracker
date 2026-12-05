'use client'
import { Component, type ReactNode } from 'react'

/**
 * Isolates another module's dashboard card: if it throws while rendering, the card simply
 * disappears instead of taking the whole dashboard down.
 */
export class SlotBoundary extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error(`[dashboard] slot "${this.props.name}" failed`, error)
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}
