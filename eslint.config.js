import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['public/build/'] },
  js.configs.recommended,
  {
    files: ['*.js', 'server/**/*.js', 'scripts/**/*.js', 'test/**/*.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['public/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
];
