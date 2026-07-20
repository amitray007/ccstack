/**
 * Bans raw hex color literals (and a few other "raw value" smells) in component code.
 * Per the stack KB (D8) and DESIGN.md: components consume role tokens ONLY — never raw
 * hex. Design tokens live in exactly one place: app/web/src/theme.css.
 *
 * This rule flags:
 *   - any string literal or template literal containing a #RGB/#RRGGBB/#RRGGBBAA hex color
 *   - inline style objects setting color-ish properties to a hex literal
 *
 * It does NOT flag theme.css (CSS files aren't linted by this rule; only .ts/.tsx are).
 */

const HEX_COLOR_RE = /#(?:[0-9a-fA-F]{3,4}){1,2}\b/;

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: "problem",
    docs: {
      description: "disallow raw hex color literals outside theme.css — use role tokens",
    },
    schema: [],
    messages: {
      rawHex:
        "Raw hex color literal '{{value}}' found in component code. Use a role token " +
        "(e.g. var(--text), text-text, bg-bg-raised) instead — tokens live only in " +
        "app/web/src/theme.css.",
    },
  },
  create(context) {
    /** @param {import('estree').Node} node @param {string} value */
    function check(node, value) {
      const match = HEX_COLOR_RE.exec(value);
      if (match) {
        context.report({ node, messageId: "rawHex", data: { value: match[0] } });
      }
    }

    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
    };
  },
};
