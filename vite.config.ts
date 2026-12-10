import { defineConfig } from 'vite'

// GitHub Pages serves this project from its repository subpath; local dev runs at /.
export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? '/Demo-Barbershop-UI/' : '/',
}))
