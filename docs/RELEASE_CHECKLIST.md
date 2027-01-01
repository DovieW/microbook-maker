# Release checklist

## Code and source release

- Match the root and workspace versions and lockfile. Review the [changelog](../CHANGELOG.md), [release notes](../RELEASE_NOTES.md), links and public examples.
- Run [the local checks](VERIFICATION.md). Include the frozen Basic fixtures, Rich text extraction, actual PDF geometry, browser tests and local hosted workflow. Test a copy of an older synthetic library across a restart.
- Review the exact staged changes and scan for private data. Use public-domain or synthetic fixtures. Keep books, credentials, local reports and user-specific deployment details out of the repository.
- Push the signed commit to the default branch, check its revision, then publish a matching signed version tag and GitHub release. Document any untested platforms or physical checks.

## Optional rollout

Publishing a release does not deploy anything. The [container](../.github/workflows/docker-build.yml), [verification](../.github/workflows/check.yml) and [hosted](../.github/workflows/cloudflare.yml) workflows are available on demand.

- Build from the verified revision. Check each architecture you intend to distribute with `node tools/verify-runtime.mjs IMAGE amd64` or `arm64`. Record the image identity and test on isolated storage.
- Before a self-hosted switch, follow [backup, access and rollback steps](../DEPLOYMENT.md). Verify health, History, import, Apply and download through the protected entry point.
- Test a physical duplex sheet at actual size before a large run. Check direction, print margins, readability, creases and any cuts or signature order.
