'use client'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogTitle from '@mui/material/DialogTitle'
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

type ConfirmOptions = {
  title: string
  message?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
}

const Ctx = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false)

/** `const confirm = useConfirm(); if (await confirm({ title: 'ลบรายการนี้?', destructive: true })) …` */
export function useConfirm() {
  return useContext(Ctx)
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<((v: boolean) => void) | null>(null)
  const confirm = useCallback((o: ConfirmOptions) => {
    setOpts(o)
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
    })
  }, [])
  const close = (v: boolean) => {
    resolver.current?.(v)
    resolver.current = null
    setOpts(null)
  }
  return (
    <Ctx.Provider value={confirm}>
      {children}
      <Dialog open={!!opts} onClose={() => close(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{opts?.title}</DialogTitle>
        {opts?.message && (
          <DialogContent>
            <DialogContentText component="div">{opts.message}</DialogContentText>
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => close(false)} color="inherit">
            {opts?.cancelLabel ?? 'ยกเลิก'}
          </Button>
          <Button onClick={() => close(true)} variant="contained" color={opts?.destructive ? 'error' : 'primary'} autoFocus>
            {opts?.confirmLabel ?? 'ยืนยัน'}
          </Button>
        </DialogActions>
      </Dialog>
    </Ctx.Provider>
  )
}
