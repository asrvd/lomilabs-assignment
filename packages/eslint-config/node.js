import globals from "globals"

import { config as baseConfig } from "./base.js"

/**
 * ESLint configuration for Node.js apps and packages.
 *
 * @type {import("eslint").Linter.Config[]}
 */
export const config = [
  ...baseConfig,
  {
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
]
