'use client'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import { useTheme } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import type { ReactNode } from 'react'

/**
 * Standard modal form: centred card on desktop, full-screen sheet on phones. Wraps the body in
 * a <form> so Enter submits. Use for every create / edit dialog so they all feel the same.
 */
export function FormDialog({
  open,
  onClose,
  title,
  children,
  onSubmit,
  submitLabel = 'บันทึก',
  cancelLabel = 'ยกเลิก',
  busy,
  disabled,
  maxWidth = 'sm',
  extraActions,
  hideActions,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  onSubmit?: () => void | Promise<void>
  submitLabel?: string
  cancelLabel?: string
  busy?: boolean
  disabled?: boolean
  maxWidth?: 'xs' | 'sm' | 'md' | 'lg'
  /** rendered on the left of the action row (e.g. a delete button) */
  extraActions?: ReactNode
  hideActions?: boolean
}) {
  const theme = useTheme()
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'))
  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth={maxWidth} fullScreen={fullScreen} scroll="paper">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void onSubmit?.()
        }}
        style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}
        noValidate
      >
        <DialogTitle sx={{ pr: 7 }}>
          {title}
          <IconButton aria-label="ปิด" onClick={onClose} disabled={busy} sx={{ position: 'absolute', right: 12, top: 12 }}>
            <CloseOutlinedIcon />
          </IconButton>
        </DialogTitle>
        {/* top padding leaves room for the first field's floating label; 24px between fields keeps each
            label clearly attached to its own box rather than the one above */}
        <DialogContent sx={{ pt: '14px !important' }}>
          <Stack spacing={3}>{children}</Stack>
        </DialogContent>
        {!hideActions && (
          <DialogActions sx={{ justifyContent: extraActions ? 'space-between' : 'flex-end' }}>
            {extraActions}
            <Stack direction="row" spacing={1}>
              <Button onClick={onClose} color="inherit" disabled={busy}>
                {cancelLabel}
              </Button>
              {onSubmit && (
                <Button type="submit" variant="contained" loading={busy} disabled={disabled}>
                  {submitLabel}
                </Button>
              )}
            </Stack>
          </DialogActions>
        )}
      </form>
    </Dialog>
  )
}
