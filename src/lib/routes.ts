/**
 * Single source of truth for in-app URLs. Always link through these helpers so modules can
 * reference each other's pages without knowing their file layout.
 */
export const routes = {
  home: () => '/',
  inbox: (actionId?: string) => (actionId ? `/inbox?action=${actionId}` : '/inbox'),

  portfolios: () => '/portfolios',
  portfolio: (id: string) => `/portfolios/${id}`,
  /** instrument / holding detail: price chart, positions across portfolios, thesis, related notes */
  instrument: (id: string) => `/instruments/${id}`,
  transactions: (q?: { portfolioId?: string; instrumentId?: string; status?: string }) => {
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
  hygiene: () => '/watch?tab=hygiene',

  tax: (year?: number) => (year ? `/tax?year=${year}` : '/tax'),
  taxConfig: (year?: number) => (year ? `/tax/config?year=${year}` : '/tax/config'),

  buckets: () => '/buckets',
  bucket: (id: string) => `/buckets/${id}`,

  ai: () => '/ai',
  aiReport: (id: string) => `/ai/${id}`,
  aiPrompts: () => '/ai/prompts',

  notes: () => '/notes',
  note: (id: string) => `/notes/${id}`,
  noteIdeas: () => '/notes/ideas',
  noteSearch: (q?: string) => `/notes/search${q ? `?q=${encodeURIComponent(q)}` : ''}`,
  noteTrash: () => '/notes/trash',

  review: () => '/review',
  reviewSession: (kind: 'weekly' | 'monthly', periodKey?: string) =>
    `/review/${kind}${periodKey ? `?period=${periodKey}` : ''}`,
  journal: () => '/review/journal',

  reports: () => '/reports',
  reportPerformance: () => '/reports/performance',
  reportDividends: () => '/reports/dividends',
  reportTax: (year?: number) => `/reports/tax${year ? `?year=${year}` : ''}`,

  alerts: () => '/alerts',
  notifications: () => '/alerts?tab=notifications',

  settings: () => '/settings',
  settingsProfile: () => '/settings/profile',
  settingsRisk: () => '/settings/risk',
  settingsTokens: () => '/settings/tokens',
  settingsData: () => '/settings/data',
  settingsSystem: () => '/settings/system',

  login: () => '/login',
  setup: () => '/setup',
} as const
