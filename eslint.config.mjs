import next from 'eslint-config-next'

const config = [
  { ignores: ['.next/**', 'node_modules/**', 'coverage/**', 'drizzle/**', 'public/**', 'next-env.d.ts'] },
  ...next,
  {
    rules: {
      'react-hooks/set-state-in-effect': 'off',
    },
  },
]

export default config
