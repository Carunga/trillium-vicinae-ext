# Vicinae Trilium Extension

This is a Vicinae extension for interacting with Trilium Notes.

## Project Context

- **Repository**: https://github.com/Carunga/trillium-vicinae-ext
- **Working Directory**: `/home/seb/Dokumente/scripts/trilium`

## Development Guidelines

### IMPORTANT: Commit Frequently

When working on new features or fixes:
1. Verify the feature/fix works correctly in Vicinae
2. Commit changes to git as soon as they are working
3. Use meaningful commit messages describing what was added/fixed

### Running the Extension

```bash
# Install dependencies (if needed)
nix-shell -p nodejs --run "npm install"

# Start development mode
nix-shell -p nodejs --run "npm run dev"

# Build for production
nix-shell -p nodejs --run "npm run build"
```

### Code Style

- Use Biome for formatting: `npm run format`
- Check for linting issues: `npm run lint`
