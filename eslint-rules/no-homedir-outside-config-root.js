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

    // Local names bound to os.homedir, including renamed imports
    // (`import { homedir as h } from "node:os"`), which a name-only match would miss.
    const homedirAliases = new Set(["homedir"]);

    return {
      ImportDeclaration(node) {
        const src = node.source.value;
        if (src !== "os" && src !== "node:os") return;
        for (const spec of node.specifiers) {
          if (
            spec.type === "ImportSpecifier" &&
            spec.imported.type === "Identifier" &&
            spec.imported.name === "homedir"
          ) {
            homedirAliases.add(spec.local.name);
          }
        }
      },
      CallExpression(node) {
        const callee = node.callee;
        // homedir() — imported directly, or under any local alias of os.homedir
        if (callee.type === "Identifier" && homedirAliases.has(callee.name)) {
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
