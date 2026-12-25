import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The build is one self-contained index.html: it opens without a server.
export default defineConfig({ plugins: [viteSingleFile()], base: './' });
