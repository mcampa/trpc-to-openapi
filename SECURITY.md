# Security policy

## Reporting a vulnerability

Please report security issues privately, through GitHub's [private vulnerability reporting](https://github.com/mcampa/trpc-to-openapi/security/advisories/new), not in a public issue or pull request.

Include what you found, the version you tested, and the steps or a proof of concept that reproduce it. The report stays private between you and the maintainer until a fix is released.

## Supported versions

Security fixes go into the latest 3.x release.

## Verifying a release

Every release is published from this repository's [release workflow](.github/workflows/release.yml) through npm trusted publishing, with provenance. To check that the version you installed was built here, run `npm audit signatures` in your project.
