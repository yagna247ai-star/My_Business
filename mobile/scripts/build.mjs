// Bundle src/app.js (with Capacitor, jsQR and qrcode-generator) into www/app.js for the phone app.
import { build } from 'esbuild';
await build({
  entryPoints: ['src/app.js'], bundle: true, format: 'esm', target: ['chrome100', 'safari15'],
  outfile: 'www/app.js', minify: true, sourcemap: false, legalComments: 'external',
});
console.log('built www/app.js');
