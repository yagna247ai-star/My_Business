# static - browser files the front end serves

Bundled so scanning and labels work with no internet.

| File | What | Version | Licence |
|---|---|---|---|
| `jsQR.js` | reads QR codes from camera frames and photos | jsqr 1.4.0 | Apache-2.0, see `jsQR-LICENSE.txt` |
| `qrcode.js` | draws QR labels | qrcode-generator 2.0.4 (Kazuhiko Arase) | MIT, header inside the file |

Served only by name from `_tools/web.py` (`/static/jsQR.js`, `/static/qrcode.js`); nothing else in this folder is reachable.
