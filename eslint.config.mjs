import next from 'eslint-config-next'

const config = [
  { ignores: ['.next/**', 'node_modules/**', 'coverage/**', 'drizzle/**', 'public/**', 'next-env.d.ts'] },
  ...next,
  {
    rules: {
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // `useTestDb()` is a vitest helper, not a React hook
    files: ['**/*.test.ts', '**/*.test.tsx', 'tests/**', 'e2e/**'],
    rules: { 'react-hooks/rules-of-hooks': 'off' },
  },
]

export default config
