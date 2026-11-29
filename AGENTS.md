# Game Bundle development

Work in this independent repository. All project source, data, assets, tests, reports and build tooling belong here. Use local milestone commits. Publishing and remote setup require a separate request.

Use Node 24 LTS and npm ci. npm run dev starts the app. npm test runs rules and property tests. npm run build type-checks and creates the portable dist directory, including its offline inventory. For routine changes, build once, run npm run test:smoke, and exercise the changed behavior in the relevant browsers against that build. npm run test:e2e runs the full three-engine production suite for broad release checks.

Game engines are pure TypeScript. Inject a seed and keep decisions independent of the browser, animation timings and wall clock. Hearts bots receive only their seat observation. Treat save and generator versions as compatibility contracts. Reproduce rule defects with fixed seeds or small staged positions.

Keep dependency and asset licenses beside the inputs and available in the offline credits. A normal build uses checked-in game data. Add every runtime asset to the offline inventory and measure critical and complete transfer size.

Verify rendered desktop and phone screens, keyboard/touch controls, reduced motion and the production service worker. Record actual environments and limitations. Preserve other contributors' edits.
