'use client'
import { createTheme, type Shadows } from '@mui/material/styles'
import type {} from '@mui/x-date-pickers/themeAugmentation'

const SOFT = 'var(--pt-shadow)'
const shadows = ['none', ...Array.from({ length: 24 }, () => SOFT)] as Shadows

/**
 * Pastel Material theme (D-01). Colour schemes switch with the `.light` / `.dark` class on <html>.
 * Surfaces and text read the --pt-* variables from globals.css so plain CSS and MUI stay in sync.
 */
export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'class' },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: '#5B6CD0', light: '#8E9BF0', dark: '#3F4BB0', contrastText: '#fff' },
        secondary: { main: '#2F9E74', light: '#6FCFA8', dark: '#1F7A55', contrastText: '#fff' },
        success: { main: '#1F9D6B', light: '#6FCFA8', dark: '#1F7A55' },
        warning: { main: '#C98A0A', light: '#F2CF63', dark: '#8A6608' },
        error: { main: '#D9535B', light: '#F09A9A', dark: '#B23B43' },
        info: { main: '#3D8FC9', light: '#86C5F0', dark: '#1F6A9E' },
        background: { default: '#F7F7FB', paper: '#FFFFFF' },
        text: { primary: '#2B2D42', secondary: '#6B6F85' },
        divider: '#ECECF4',
        action: { hover: 'rgba(91,108,208,0.06)', selected: 'rgba(91,108,208,0.10)' },
      },
    },
    dark: {
      palette: {
        primary: { main: '#9AA6F5', light: '#C3CAFF', dark: '#6C7BDD', contrastText: '#15161C' },
        secondary: { main: '#7FD6B2', light: '#A6EBCF', dark: '#4FB38C', contrastText: '#15161C' },
        success: { main: '#5FD3A2' },
        warning: { main: '#F2D67D' },
        error: { main: '#F28B92' },
        info: { main: '#93CCF2' },
        background: { default: '#15161C', paper: '#1D1F27' },
        text: { primary: '#E8E9F3', secondary: '#A3A7BD' },
        divider: '#2E3140',
        action: { hover: 'rgba(154,166,245,0.08)', selected: 'rgba(154,166,245,0.14)' },
      },
    },
  },
  typography: {
    fontFamily: 'var(--font-plex-thai), "IBM Plex Sans Thai", system-ui, -apple-system, sans-serif',
    fontSize: 14,
    h1: { fontSize: '2rem', fontWeight: 700, lineHeight: 1.25 },
    h2: { fontSize: '1.625rem', fontWeight: 700, lineHeight: 1.3 },
    h3: { fontSize: '1.375rem', fontWeight: 700, lineHeight: 1.3 },
    h4: { fontSize: '1.2rem', fontWeight: 600, lineHeight: 1.35 },
    h5: { fontSize: '1.0625rem', fontWeight: 600, lineHeight: 1.4 },
    h6: { fontSize: '0.975rem', fontWeight: 600, lineHeight: 1.4 },
    subtitle1: { fontSize: '0.95rem', fontWeight: 500 },
    subtitle2: { fontSize: '0.85rem', fontWeight: 500 },
    body1: { fontSize: '0.95rem', lineHeight: 1.6 },
    body2: { fontSize: '0.875rem', lineHeight: 1.55 },
    caption: { fontSize: '0.78rem', lineHeight: 1.45 },
    overline: { fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'none' },
    button: { fontWeight: 600, textTransform: 'none' },
  },
  shape: { borderRadius: 12 },
  shadows,
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { backgroundColor: 'var(--pt-bg)' },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 999, paddingInline: 18, minHeight: 38 },
        sizeSmall: { minHeight: 32, paddingInline: 14 },
        outlined: { borderColor: 'var(--pt-border)' },
      },
    },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 12 } } },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: { backgroundImage: 'none' },
        rounded: { borderRadius: 'var(--pt-radius)' },
        outlined: { borderColor: 'var(--pt-border)' },
      },
    },
    MuiCard: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: { root: { borderRadius: 'var(--pt-radius)', borderColor: 'var(--pt-border)' } },
    },
    MuiChip: {
      styleOverrides: { root: { borderRadius: 999, fontWeight: 500 }, sizeSmall: { fontSize: '0.75rem' } },
    },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiSelect: { defaultProps: { size: 'small' } },
    // Small fields get MUI's 40px default → 44px: Thai vowel/tone marks need the air, and it is a
    // comfortable tap target. The resting label is re-centred to match (MUI: translate(14px, 9px)).
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          '&.MuiInputBase-sizeSmall .MuiInputBase-input': { paddingTop: 11, paddingBottom: 11 },
          '&.MuiInputBase-sizeSmall.MuiInputBase-multiline': { paddingTop: 11, paddingBottom: 11 },
          '&.MuiInputBase-sizeSmall.MuiInputBase-multiline .MuiInputBase-input': { paddingTop: 0, paddingBottom: 0 },
        },
        notchedOutline: { borderColor: 'var(--pt-border)' },
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        sizeSmall: { '&.MuiInputLabel-outlined:not(.MuiInputLabel-shrink)': { transform: 'translate(14px, 11px) scale(1)' } },
      },
    },
    MuiAutocomplete: {
      styleOverrides: {
        // Autocomplete pads the root (6px) + input (2.5px); top it up to the same 44px as a TextField
        root: { '& .MuiOutlinedInput-root.MuiInputBase-sizeSmall': { paddingTop: 8.5, paddingBottom: 8.5 } },
      },
    },
    MuiFormHelperText: {
      styleOverrides: { root: { marginTop: 6, '&.MuiFormHelperText-sizeSmall': { marginTop: 6 } } },
    },
    MuiFormControlLabel: { styleOverrides: { label: { lineHeight: 1.5 } } },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: 20, border: '1px solid var(--pt-border)' } },
    },
    MuiDialogTitle: { styleOverrides: { root: { fontWeight: 600, fontSize: '1.1rem' } } },
    MuiDialogActions: { styleOverrides: { root: { padding: '12px 24px 20px' } } },
    MuiDrawer: { styleOverrides: { paper: { borderColor: 'var(--pt-border)' } } },
    MuiMenu: { styleOverrides: { paper: { border: '1px solid var(--pt-border)', borderRadius: 14 } } },
    MuiPopover: { styleOverrides: { paper: { border: '1px solid var(--pt-border)', borderRadius: 14 } } },
    MuiTooltip: { defaultProps: { enterTouchDelay: 0, leaveTouchDelay: 5000 }, styleOverrides: { tooltip: { fontSize: '0.75rem', borderRadius: 8 } } },
    MuiTabs: {
      defaultProps: { variant: 'scrollable', scrollButtons: 'auto', allowScrollButtonsMobile: true },
      styleOverrides: { root: { minHeight: 42 }, indicator: { height: 3, borderRadius: 3 } },
    },
    MuiTab: { styleOverrides: { root: { minHeight: 42, textTransform: 'none', fontWeight: 500 } } },
    MuiTableCell: {
      styleOverrides: {
        root: { borderBottomColor: 'var(--pt-border)' },
        head: { color: 'var(--pt-text-2)', fontWeight: 600, fontSize: '0.78rem', whiteSpace: 'nowrap' },
      },
    },
    MuiLinearProgress: {
      styleOverrides: { root: { borderRadius: 999, height: 8, backgroundColor: 'var(--pt-grey-bg)' }, bar: { borderRadius: 999 } },
    },
    MuiAlert: { styleOverrides: { root: { borderRadius: 14 } } },
    MuiListItemButton: { styleOverrides: { root: { borderRadius: 12 } } },
    MuiToggleButton: { styleOverrides: { root: { textTransform: 'none', borderRadius: 12, borderColor: 'var(--pt-border)' } } },
    MuiBottomNavigationAction: { styleOverrides: { label: { fontSize: '0.68rem', '&.Mui-selected': { fontSize: '0.7rem' } } } },
  },
})
