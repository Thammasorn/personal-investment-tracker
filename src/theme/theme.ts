'use client'
import { createTheme, type Shadows } from '@mui/material/styles'
import type {} from '@mui/x-date-pickers/themeAugmentation'

const SOFT = 'var(--pt-shadow)'
const shadows = ['none', ...Array.from({ length: 24 }, () => SOFT)] as Shadows

/**
 * Ink + lime theme (D-01): neutral canvas, borderless rounded cards, pill-shaped controls.
 * Colour schemes switch with the `.light` / `.dark` class on <html>. Surfaces and text read the
 * --pt-* variables from globals.css so plain CSS and MUI stay in sync. `primary` is the action
 * colour: ink on light, lime on dark (--pt-solid).
 */
export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'class' },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: '#15161A', light: '#4A4C55', dark: '#2E3038', contrastText: '#fff' },
        secondary: { main: '#3D7A0A', light: '#B9F53C', dark: '#2C5A06', contrastText: '#fff' },
        success: { main: '#15965C', light: '#6FCFA8', dark: '#0F7446' },
        warning: { main: '#C98A0A', light: '#F2CF63', dark: '#8A6608' },
        error: { main: '#DC4C54', light: '#F09A9A', dark: '#B23B43' },
        info: { main: '#3D8FC9', light: '#86C5F0', dark: '#1F6A9E' },
        background: { default: '#F1F1F4', paper: '#FFFFFF' },
        text: { primary: '#15161A', secondary: '#6B6D76' },
        divider: '#E7E7EC',
        action: { hover: 'rgba(21,22,26,0.05)', selected: 'rgba(21,22,26,0.08)' },
      },
    },
    dark: {
      palette: {
        primary: { main: '#B9F53C', light: '#D3FA85', dark: '#A5E028', contrastText: '#172006' },
        secondary: { main: '#B9F53C', light: '#D3FA85', dark: '#A5E028', contrastText: '#172006' },
        success: { main: '#5FDC96' },
        warning: { main: '#F2D67D' },
        error: { main: '#FF8088' },
        info: { main: '#93CCF2' },
        background: { default: '#0F1113', paper: '#1A1C20' },
        text: { primary: '#F3F4F6', secondary: '#9B9FA9' },
        divider: '#2C2F36',
        action: { hover: 'rgba(255,255,255,0.06)', selected: 'rgba(255,255,255,0.10)' },
      },
    },
  },
  typography: {
    fontFamily: 'var(--font-plex-thai), "IBM Plex Sans Thai", var(--font-emoji), system-ui, -apple-system, sans-serif',
    fontSize: 14,
    h1: { fontSize: '2.125rem', fontWeight: 600, lineHeight: 1.25 },
    h2: { fontSize: '1.75rem', fontWeight: 600, lineHeight: 1.3 },
    h3: { fontSize: '1.5rem', fontWeight: 600, lineHeight: 1.3 },
    h4: { fontSize: '1.25rem', fontWeight: 600, lineHeight: 1.35 },
    h5: { fontSize: '1.0625rem', fontWeight: 600, lineHeight: 1.4 },
    h6: { fontSize: '1rem', fontWeight: 600, lineHeight: 1.4 },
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
        root: { borderRadius: 999, paddingInline: 20, minHeight: 40 },
        sizeSmall: { minHeight: 32, paddingInline: 14 },
        sizeLarge: { minHeight: 48, paddingInline: 26 },
        outlined: { borderColor: 'var(--pt-border)', backgroundColor: 'var(--pt-surface)' },
      },
    },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 999 } } },
    MuiFab: {
      styleOverrides: {
        primary: {
          backgroundColor: 'var(--pt-accent)',
          color: 'var(--pt-accent-fg)',
          '&:hover': { backgroundColor: 'var(--pt-accent)', filter: 'brightness(0.95)' },
        },
      },
    },
    // Cards are borderless blocks on the canvas; a card inside another surface (card, dialog, drawer)
    // becomes a tinted inset. `:where()` keeps the specificity of a plain class so `sx` still wins.
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: { backgroundImage: 'none' },
        rounded: { borderRadius: 'var(--pt-radius)' },
        outlined: {
          borderColor: 'var(--pt-card-border)',
          ':where(.MuiPaper-root) &': { backgroundColor: 'var(--pt-surface-2)', borderRadius: 18 },
        },
      },
    },
    MuiCard: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: { root: { borderRadius: 'var(--pt-radius)' } },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 999, fontWeight: 500 },
        sizeSmall: { fontSize: '0.75rem' },
        outlined: { borderColor: 'var(--pt-border)' },
      },
    },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiSelect: { defaultProps: { size: 'small' } },
    // Small fields get MUI's 40px default → 44px: Thai vowel/tone marks need the air, and it is a
    // comfortable tap target. The resting label is re-centred to match (MUI: translate(14px, 9px)).
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 14,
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
      styleOverrides: { paper: { borderRadius: 28, border: '1px solid var(--pt-border)' }, paperFullScreen: { borderRadius: 0, border: 0 } },
    },
    MuiDialogTitle: { styleOverrides: { root: { fontWeight: 600, fontSize: '1.15rem', padding: '20px 24px 12px' } } },
    MuiDialogActions: { styleOverrides: { root: { padding: '12px 24px 20px' } } },
    MuiDrawer: { styleOverrides: { paper: { borderColor: 'var(--pt-border)' } } },
    MuiMenu: { styleOverrides: { paper: { border: '1px solid var(--pt-border)', borderRadius: 18 }, list: { padding: 6 } } },
    MuiMenuItem: { styleOverrides: { root: { borderRadius: 12, minHeight: 40 } } },
    MuiPopover: { styleOverrides: { paper: { border: '1px solid var(--pt-border)', borderRadius: 18 } } },
    MuiTooltip: {
      defaultProps: { enterTouchDelay: 0, leaveTouchDelay: 5000 },
      styleOverrides: { tooltip: { fontSize: '0.75rem', borderRadius: 10, padding: '6px 10px' } },
    },
    // Tabs are a row of pills; the selected one is filled with the action colour.
    MuiTabs: {
      defaultProps: { variant: 'scrollable', scrollButtons: 'auto', allowScrollButtonsMobile: true },
      styleOverrides: {
        root: {
          minHeight: 44,
          // a scrollable pill row on a phone: the right edge fades out so a cut-off tab reads as
          // "more this way" (also where a page turns the scroll buttons off). The row ends with the
          // same padding, so the last pill is fully visible once scrolled to the end.
          '@media (max-width: 899.95px)': {
            '& .MuiTabs-scrollableX': {
              maskImage: 'linear-gradient(to right, black calc(100% - 32px), transparent)',
              WebkitMaskImage: 'linear-gradient(to right, black calc(100% - 32px), transparent)',
            },
            '& .MuiTabs-scrollableX > .MuiTabs-list': { paddingRight: 32 },
          },
        },
        indicator: { display: 'none' },
        list: { gap: 6, alignItems: 'center' },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          minHeight: 38,
          minWidth: 0,
          paddingInline: 16,
          borderRadius: 999,
          textTransform: 'none',
          fontWeight: 500,
          color: 'var(--pt-text-2)',
          transition: 'background-color .15s, color .15s',
          '&:hover': { backgroundColor: 'var(--pt-hover)' },
          '&.Mui-selected': { backgroundColor: 'var(--pt-solid)', color: 'var(--pt-solid-fg)', fontWeight: 600 },
          // a count pill after the label (<Stack><span>label</span><pill/></Stack>) flips to the highlight pair
          '&.Mui-selected .MuiStack-root > span + *': { backgroundColor: 'var(--pt-solid-2)', color: 'var(--pt-solid-2-fg)' },
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { borderBottomColor: 'var(--pt-border)' },
        head: { color: 'var(--pt-text-2)', fontWeight: 600, fontSize: '0.78rem', whiteSpace: 'nowrap' },
      },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: { borderRadius: 999, height: 8, backgroundColor: 'var(--pt-grey-bg)' },
        bar: { borderRadius: 999 },
      },
    },
    MuiAlert: { styleOverrides: { root: { borderRadius: 18 } } },
    MuiListItemButton: { styleOverrides: { root: { borderRadius: 14 } } },
    // Segmented control: a tinted capsule whose selected segment lifts onto the surface colour.
    MuiToggleButtonGroup: {
      styleOverrides: {
        root: { backgroundColor: 'var(--pt-grey-bg)', borderRadius: 999, padding: 3, gap: 2 },
        grouped: { border: 0, borderRadius: '999px !important', margin: '0 !important' },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          borderRadius: 999,
          borderColor: 'var(--pt-border)',
          paddingInline: 14,
          color: 'var(--pt-text-2)',
          '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: 'var(--pt-solid)', color: 'var(--pt-solid-fg)' },
        },
      },
    },
    MuiBottomNavigationAction: { styleOverrides: { label: { fontSize: '0.68rem', '&.Mui-selected': { fontSize: '0.7rem' } } } },
    // Date pickers (<DateField>): the field matches a TextField (14px corners, 44px small); the calendar is a
    // rounded sheet of circular days — selected = the action colour, today = an accent ring.
    MuiPickersOutlinedInput: {
      styleOverrides: {
        root: { borderRadius: 14, '&.MuiPickersInputBase-inputSizeSmall .MuiPickersInputBase-sectionsContainer': { paddingTop: 11, paddingBottom: 11 } },
        notchedOutline: { borderColor: 'var(--pt-border)' },
        sectionsContainer: { fontVariantNumeric: 'tabular-nums' },
      },
    },
    MuiPickerPopper: {
      styleOverrides: { paper: { borderRadius: 24, border: '1px solid var(--pt-border)', boxShadow: 'var(--pt-shadow)', marginTop: 6 } },
    },
    MuiPickersCalendarHeader: {
      styleOverrides: { root: { paddingLeft: 20, marginTop: 14 }, label: { fontWeight: 600, fontSize: '0.95rem' } },
    },
    MuiDayCalendar: { styleOverrides: { weekDayLabel: { color: 'var(--pt-text-2)', fontWeight: 600, fontSize: '0.72rem' } } },
    MuiPickerDay: {
      styleOverrides: {
        root: {
          fontSize: '0.85rem',
          fontVariantNumeric: 'tabular-nums',
          '&:hover': { backgroundColor: 'var(--pt-hover)' },
          '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected:focus': { backgroundColor: 'var(--pt-solid)', color: 'var(--pt-solid-fg)', fontWeight: 600 },
        },
        today: { '&:not(.Mui-selected)': { border: 0, boxShadow: 'inset 0 0 0 2px var(--pt-accent)', fontWeight: 600 } },
      },
    },
    MuiYearCalendar: {
      styleOverrides: {
        button: { borderRadius: 999, '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected:focus': { backgroundColor: 'var(--pt-solid)', color: 'var(--pt-solid-fg)' } },
      },
    },
    MuiMonthCalendar: {
      styleOverrides: {
        button: { borderRadius: 999, '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected:focus': { backgroundColor: 'var(--pt-solid)', color: 'var(--pt-solid-fg)' } },
      },
    },
    MuiPickersLayout: {
      styleOverrides: { actionBar: { padding: '4px 12px 12px', '& .MuiButton-root': { borderRadius: 999, paddingInline: 14 } } },
    },
  },
})
