/** @type {import('jest').Config} */
module.exports = {
  ...require('../jest.config.cjs'),
  rootDir: '..',
  testMatch: ['<rootDir>/core/src/__tests__/**/*.test.ts'],
}
