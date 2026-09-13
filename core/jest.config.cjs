/** @type {import('jest').Config} */
module.exports = {
  rootDir: '../..',
  testMatch: ['<rootDir>/packages/core/src/__tests__/**/*.test.ts'],
  preset: '<rootDir>/official-social-app/node_modules/jest-expo/ios',
  setupFilesAfterEnv: [
    '<rootDir>/official-social-app/jest/jestSetup.js',
  ],
  transform: {
    '\\.[jt]sx?$': [
      'babel-jest',
      {configFile: './official-social-app/babel.config.js'},
    ],
  },
  moduleNameMapper: {
    '^@bokehsky/core$': '<rootDir>/packages/core/src/index.ts',
    '^@bokehsky/core/(.*)$': '<rootDir>/packages/core/src/$1',
    '^#/(.*)$': '<rootDir>/official-social-app/src/$1',
  },
}
