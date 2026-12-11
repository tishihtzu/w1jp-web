import { defineConfig } from 'vite'
import { resolve } from 'path'

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        hab: resolve(__dirname, 'hab.html'),
        main: resolve(__dirname, 'index.html'),
        gridsquare: resolve(__dirname, 'gridsquare.html'),
        horizon: resolve(__dirname, 'horizon.html'),
        bioluminescense: resolve(__dirname, 'bioluminescense.html'),
      }
    }
  }
})
