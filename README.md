# Off the Bench

A free sports app for NBA, CBB, NFL, and CFB. It covers live scores, player props, and game weather (NFL and CFB). NHL is scores only.

The app is a React 19, TypeScript, and Vite site. The live build is at https://lilac-cipher-r42e.here.now/.

## Run it locally

```
npm install
npm run dev
```

Then open http://localhost:5173.

`npm run build` typechecks and writes a static site to `dist-static/`.

API keys and Worker secrets stay in the environment or in Wrangler secrets. Do not put keys, tokens, or `lines.json` in the repo.
