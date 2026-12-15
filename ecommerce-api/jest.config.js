module.exports = {
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/tests/setup/env.js'],
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  maxWorkers: 1,        // sab files ek hi test database share karti hain, to ek-ek karke
  testTimeout: 30000,   // Atlas (internet) par transactions slow ho sakti hain
  restoreMocks: true,   // jest.spyOn har test ke baad apne aap hat jaye
  collectCoverageFrom: ['src/**/*.js'],
};