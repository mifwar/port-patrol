# Contributing to Port Patrol

Thanks for your interest in contributing! Here's how you can help.

## Development Setup

```bash
# Clone the repo
git clone https://github.com/mifwar/port-patrol.git
cd port-patrol

# Install dependencies (Node.js >= 24)
npm install

# Run from source
npm run dev

# Tests (parsers + headless TUI)
npm test

# Typecheck
npm run typecheck

# Build a native binary
npm run build
./dist/port-patrol
```

The TUI is tested without a terminal: `src/app.test.ts` drives the app with
`createTestApp` and reads the rendered screen, so add a case there for any new
key, dialog or layout behavior.

## Pull Request Guidelines

1. Fork the repo and create your branch from `main`
2. Test your changes locally with `npm test` and `npm run build`
3. Run `npm run format` before committing
4. Submit a PR with a clear description

## Ideas for Contributions

Check the [open issues](https://github.com/mifwar/port-patrol/issues) — good
first issues are labeled as such.
