import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default [
  {
    ignores: ["dist/**/*", "node_modules/**/*", "*.js", "*.html"],
  },
  firebaseRulesPlugin.configs["flat/recommended"],
];
