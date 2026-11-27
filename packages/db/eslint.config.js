import { config } from "@lomi/eslint-config/node"

/** @type {import("eslint").Linter.Config[]} */
export default [...config, { ignores: ["src/generated/**"] }]
