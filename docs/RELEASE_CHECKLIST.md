# Release checklist

## Before tagging

- Update the root and workspace versions, lockfile, hosted health version, release Compose image, and version references in the deployment guide. Summarize user-visible changes in [release notes](../RELEASE_NOTES.md).
- Run the [verification suite](VERIFICATION.md). When the sample changes, verify its text coverage, geometry, fonts, and download, then update its settings and attribution alongside the PDF.
- Check an upgrade on copied library storage when changing import, persistence, or migration code. Verify existing sources, saved PDFs, kept versions, and imports.
- Check one physical duplex sheet after a print-layout change. Verify orientation, legibility, margins, and the expected folds or cuts.

## Publication and deployment

- Push the version tag that matches the package version. The [release workflow](../.github/workflows/docker-build.yml) runs the full verification suite and tests the Linux x86-64 and ARM64 runtime images on native runners before publishing the combined image and GitHub release assets.
- Confirm the release assets and published Docker architectures. Track the completed checks in [GitHub Actions](https://github.com/DovieW/microbook-maker/actions).
- Treat a push to `master` as a potential hosted deployment. The [Cloudflare workflow](../.github/workflows/cloudflare.yml) listens for successful verification of pushes to the default branch. See the [hosting guide](PUBLIC_HOSTING.md) for credentials and dry-run instructions.
- Before a self-hosted upgrade, record the current image digest and take backups of both persistent volumes. After deployment, check health, import, Apply, download, and History. Use the existing mounts and port. Follow the [deployment and rollback guide](../DEPLOYMENT.md).

Use synthetic or public-domain fixtures in the repo. Keep credentials, private test files, and local verification reports outside tracked files.
