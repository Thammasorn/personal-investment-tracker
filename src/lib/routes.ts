/**
 * Single source of truth for in-app URLs. Always link through these helpers so modules can
 * reference each other's pages without knowing their file layout.
 */
export const routes = {
  home: () => '/',
  inbox: (actionId?: string) => (actionId ? `/inbox?action=${actionId}` : '/inbox'),
  /** inbox tab (`todo` | `snoozed` | `decided`), optionally with an item's detail open */
  inboxTab: (tab: 'todo' | 'snoozed' | 'decided', actionId?: string) => {
    const p = new URLSearchParams()
    if (tab !== 'todo') p.set('tab', tab)
    if (actionId) p.set('action', actionId)
    return `/inbox${p.size ? `?${p}` : ''}`
  },

  /** `new`: opens the create-portfolio dialog straight away (first run, quick-add without a portfolio) */
  portfolios: (q?: { new?: boolean }) => (q?.new ? '/portfolios?new=1' : '/portfolios'),
  portfolio: (id: string) => `/portfolios/${id}`,
  /** instrument / holding detail: price chart, positions across portfolios, thesis, related notes */
  instrument: (id: string) => `/instruments/${id}`,
  transactions: (q?: { portfolioId?: string; instrumentId?: string; status?: string; batch?: string }) => {
    const p = new URLSearchParams(Object.entries(q ?? {}).filter(([, v]) => v) as [string, string][])
    return `/transactions${p.size ? `?${p}` : ''}`
  },
  importCsv: (portfolioId?: string) => `/transactions/import${portfolioId ? `?portfolioId=${portfolioId}` : ''}`,

  goals: () => '/goals',
  goal: (id: string) => `/goals/${id}`,
  /** Investment Policy (IPS) editor + drift / rebalance for one portfolio */
  strategy: (portfolioId: string) => `/strategy/${portfolioId}`,

  watch: () => '/watch',
  watchlist: () => '/watch?tab=watchlist',
  /** buy plans tab with one plan opened (WATCH-07…16) */
  buyPlan: (planId: string) => `/watch?tab=watchlist&plan=${planId}`,
  hygiene: () => '/watch?tab=hygiene',
  following: () => '/watch?tab=following',
  /** WATCH tabs: health | following | hygiene | thesis | watchlist | concentration */
  watchTab: (tab: 'health' | 'following' | 'hygiene' | 'thesis' | 'watchlist' | 'concentration', portfolioId?: string) =>
    `/watch?tab=${tab}${portfolioId ? `&pf=${portfolioId}` : ''}`,
  thesis: () => '/watch?tab=thesis',
  /** IDEA-01…08: strategy lenses, market regime and Claude's stock ideas */
  ideas: (lens?: string) => (lens ? `/ideas?lens=${lens.toLowerCase()}` : '/ideas'),

  tax: (year?: number) => (year ? `/tax?year=${year}` : '/tax'),
  taxConfig: (year?: number) => (year ? `/tax/config?year=${year}` : '/tax/config'),

  buckets: () => '/buckets',
  bucket: (id: string) => `/buckets/${id}`,

  ai: () => '/ai',
  aiReport: (id: string) => `/ai/${id}`,
  aiPrompts: () => '/ai/prompts',
  /** AI-15: daily research of every holding / buy-plan instrument */
  aiAssets: () => '/ai/assets',
  /** AI-15: concentration / risk level by level (all portfolios → one portfolio) and the rotation plan */
  aiPortfolio: (portfolioId?: string) => (portfolioId ? `/ai/portfolio?pf=${portfolioId}` : '/ai/portfolio'),

  /** AI-18: every question left for the AI, waiting or answered */
  aiQuestions: () => '/ai/questions',

  notes: () => '/notes',
  note: (id: string) => `/notes/${id}`,
  noteIdeas: () => '/notes/ideas',
  noteSearch: (q?: string) => `/notes/search${q ? `?q=${encodeURIComponent(q)}` : ''}`,
  noteTrash: () => '/notes/trash',

  review: () => '/review',
  reviewSession: (kind: 'weekly' | 'monthly', periodKey?: string) =>
    `/review/${kind}${periodKey ? `?period=${periodKey}` : ''}`,
  /** REV-04 decision journal, optionally filtered */
  journal: (q?: { kind?: string; mood?: string; instrumentId?: string; show?: 'all' }) => {
    const p = new URLSearchParams(Object.entries(q ?? {}).filter(([, v]) => v) as [string, string][])
    return `/review/journal${p.size ? `?${p}` : ''}`
  },

  reports: () => '/reports',
  reportPerformance: () => '/reports/performance',
  reportDividends: (year?: number) => `/reports/dividends${year ? `?year=${year}` : ''}`,
  reportTax: (year?: number) => `/reports/tax${year ? `?year=${year}` : ''}`,

  alerts: () => '/alerts',
  notifications: () => '/alerts?tab=notifications',
  alertRules: () => '/alerts?tab=rules',
  alertChannels: () => '/alerts?tab=channels',

  settings: () => '/settings',
  settingsProfile: () => '/settings/profile',
  settingsRisk: () => '/settings/risk',
  settingsTokens: () => '/settings/tokens',
  settingsData: () => '/settings/data',
  settingsSystem: () => '/settings/system',
  settingsThresholds: () => '/settings/thresholds',
  settingsSecurity: () => '/settings/security',
  settingsAbout: () => '/settings/about',
  onboarding: () => '/onboarding',
  /** shown by the service worker when a page is not in the offline cache (NFR-02) */
  offline: () => '/offline',
  /** RPT-04: full data export (route handler owned by PORT) */
  exportData: (format: 'json' | 'csv') => `/api/export?format=${format}`,

  login: () => '/login',
  setup: () => '/setup',
} as const
