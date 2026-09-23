# Contributing to Port Patrol

Thanks for your interest in contributing! Here's how you can help.

## Development Setup

```bash
# Clone the repo
git clone https://github.com/mifwar/port-patrol.git
cd port-patrol

# Install dependencies
npm install

# Run in development
npm run dev

# Tests
npm test

# Build
npm run build

# Run built version
node dist/cli.js
```

`npm run preview -- <columns> <rows> <keys>` renders the app against a fake
TTY and prints the screen, which is handy for checking layout changes at
different terminal sizes without resizing a real terminal.

## Pull Request Guidelines

1. Fork the repo and create your branch from `main`
2. Test your changes locally with `npm run build`
3. Run `npm run format` before committing
4. Submit a PR with a clear description

## Ideas for Contributions

- [ ] Better Windows process metadata (user, cwd)
- [x] Export results to JSON/CSV (`pp --json`, `pp --csv`)
- [ ] Additional port color themes
- [ ] Mouse support
- [ ] Docker container name for published ports (docker-proxy maps to a container)

## Code Style

- Use TypeScript
- Follow existing patterns in the codebase
- Keep components small and focused
- Use `.js` extensions in imports (for ESM compatibility)

## Questions?

Open an issue if you have questions or need help!
