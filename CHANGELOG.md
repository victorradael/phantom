# [3.0.0](https://github.com/victorradael/phantom/compare/v2.22.0...v3.0.0) (2026-12-15)


* feat!: migrate Phantom from Electron to a terminal UI ([d02325f](https://github.com/victorradael/phantom/commit/d02325fbcba91364310fc8dce23a275d1cb830a0))


### Bug Fixes

* **ci:** adapt semantic-release pipeline to the terminal app ([ed75b77](https://github.com/victorradael/phantom/commit/ed75b7748e80097e8e662e01cdc94c90acdedff3))
* **ci:** skip POSIX file mode assertion on Windows and test PRs ([5a64f94](https://github.com/victorradael/phantom/commit/5a64f94fc998882284f8936d2436eef676862451))
* **deps:** patch cross-spawn, brace-expansion and tar advisories ([cdff3fc](https://github.com/victorradael/phantom/commit/cdff3fc8bbf5b2503f5836265901f24f3e864fe1))


### BREAKING CHANGES

* Phantom is now a terminal application. The .deb, AppImage
and Windows installers are no longer produced.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
