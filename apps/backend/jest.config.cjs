/** @type {import("jest").Config} */
module.exports = {
  rootDir: ".",
  roots: ["<rootDir>/src"],
  testRegex: "\\.spec\\.ts$",
  testEnvironment: "node",
  transform: { "^.+\\.ts$": "ts-jest" },
  moduleNameMapper: {
    "^@config$": "<rootDir>/src/config",
    "^@infrastructure/(.+)$": "<rootDir>/src/infrastructure/$1",
    "^@shared/(.+)$": "<rootDir>/src/shared/$1",
  },
};
