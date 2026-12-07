import { defineConfig } from 'vite'

// Relative build paths let the site run both at a domain root and under a GitHub repo path.
export default defineConfig({ base: './' })
