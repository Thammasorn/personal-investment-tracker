'use client'
/** Keeps a broken document / editor crash from unmounting the page. The reload button remounts the editor. */
import Alert from '@mui/material/Alert'
import AlertTitle from '@mui/material/AlertTitle'
import Button from '@mui/material/Button'
import { Component, type ErrorInfo, Fragment, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  messages: { title: string; body: string; reload: string }
}
interface State {
  error: Error | null
  attempt: number
}

export class EditorErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, attempt: 0 }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[notes/editor] crashed', error, info.componentStack)
  }

  private readonly retry = (): void => {
    this.setState((s) => ({ error: null, attempt: s.attempt + 1 }))
  }

  override render(): ReactNode {
    const t = this.props.messages
    if (this.state.error) {
      return (
        <Alert
          severity="error"
          data-testid="editor-crashed"
          action={
            <Button color="inherit" size="small" onClick={this.retry}>
              {t.reload}
            </Button>
          }
        >
          <AlertTitle>{t.title}</AlertTitle>
          {t.body}
        </Alert>
      )
    }
    return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>
  }
}
