/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testMatch: [
    '<rootDir>/core/src/__tests__/**/*.test.ts',
    '<rootDir>/react/src/__tests__/**/*.test.tsx',
  ],
  moduleNameMapper: {
    '^@bokehsky/core$': '<rootDir>/core/src/index.ts',
    '^@bokehsky/core/(.*)$': '<rootDir>/core/src/$1',
    '^@bokehsky/react$': '<rootDir>/react/src/index.ts',
    '^@bokehsky/react/(.*)$': '<rootDir>/react/src/$1',
    '^@bokehsky/react/ui$': '<rootDir>/react/src/ui.ts',
    '^@bokehsky/bsky-adapter$': '<rootDir>/bsky-adapter/src/index.ts',
    '^@bokehsky/bsky-adapter/(.*)$': '<rootDir>/bsky-adapter/src/$1',
  },
}
