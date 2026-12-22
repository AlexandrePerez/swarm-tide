import { defineConfig } from 'vite';
import packageJson from './package.json';

export default defineConfig(({ command }) => {
  const run = process.env.GITHUB_RUN_NUMBER;
  const attempt = process.env.GITHUB_RUN_ATTEMPT ?? '1';
  const build = command === 'serve' ? 'dev' : run ? `build ${run}.${attempt}` : 'local build';
  const label = `v${packageJson.version} · ${build}`;

  return {
    base: './',
    plugins: [{
      name: 'build-label',
      transformIndexHtml: html => html.replace('<!-- build-label -->', label),
    }],
  };
});
