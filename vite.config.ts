import { defineConfig } from 'vite';

// 相対パスで出力し、GitHub Pages などサブディレクトリ配下でもそのまま動くようにする
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
});
