/**
 * R3 / D5: no module may call homedir() directly except the ConfigRoot resolver itself
 * (app/server/src/core/config-root.ts). Every other module receives a ConfigRoot value
 * threaded from startup. This is what makes the whole app testable against fixtures and
 * makes "oops I touched my real ~/.claude while testing" structurally impossible.
 *
 * Flags:
 *   - calls to an imported `homedir` (from "node:os" or "os")
 *   - calls to `os.homedir()` via a namespace import
 *   - the env-var idiom `process.env.HOME` / `process.env.USERPROFILE` used as a home-dir
 *     substitute outside the allowed file
 */

const ALLOWED_PATH_SUFFIX = "app/server/src/core/config-root.ts";

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "disallow calling homedir() (or process.env.HOME/USERPROFILE) outside the ConfigRoot resolver",
    },
    schema: [],
    messages: {
      noHomedir:
        "homedir() may only be called from config-root.ts (R3/D5). Thread a ConfigRoot " +
        "value from startup instead of resolving the home directory here.",
      noHomeEnv:
        "process.env.{{name}} may only be read from config-root.ts (R3/D5). Thread a " +
        "ConfigRoot value from startup instead.",
    },
  },
  create(context) {
    const filename = context.filename ?? context.getFilename();
    const normalized = filename.replace(/\\/g, "/");
    if (normalized.endsWith(ALLOWED_PATH_SUFFIX)) {
      return {};
    }

    return {
      CallExpression(node) {
        const callee = node.callee;
        // homedir()  — imported directly: import { homedir } from "node:os"
        if (callee.type === "Identifier" && callee.name === "homedir") {
          context.report({ node, messageId: "noHomedir" });
          return;
        }
        // os.homedir() — namespace import: import * as os from "node:os"
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property.type === "Identifier" &&
          callee.property.name === "homedir"
        ) {
          context.report({ node, messageId: "noHomedir" });
        }
      },
      MemberExpression(node) {
        // process.env.HOME / process.env.USERPROFILE
        if (
          !node.computed &&
          node.property.type === "Identifier" &&
          (node.property.name === "HOME" || node.property.name === "USERPROFILE") &&
          node.object.type === "MemberExpression" &&
          !node.object.computed &&
          node.object.property.type === "Identifier" &&
          node.object.property.name === "env" &&
          node.object.object.type === "Identifier" &&
          node.object.object.name === "process"
        ) {
          context.report({
            node,
            messageId: "noHomeEnv",
            data: { name: node.property.name },
          });
        }
      },
    };
  },
};
