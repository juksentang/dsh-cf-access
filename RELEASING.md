# Releasing

Normal semver from here on: history is kept, no repository resets.

1. Bump `version` in `package.json` (`0.0.2` for a fix, `0.1.0` for a feature).
2. `npm pack` and read the file list; the tarball must contain `index.js`, `lib/`,
   `client.js`, `cordis.patch.yml`, `locale/`, `docs/`, `icon.svg`, `README.md`,
   `README.zh.md`, `LICENSE`.
3. Commit, tag, push:

   ```sh
   git add -A
   git commit -m "<what changed>"
   git tag -a v0.0.2 -m "dsh-cf-access 0.0.2"
   git push origin main
   git push origin v0.0.2
   ```

4. Publish the GitHub release with the tarball:

   ```sh
   gh release create v0.0.2 ../dsh-cf-access-0.0.2.tgz \
     --title "v0.0.2" --notes-file /tmp/notes.md
   ```

5. Point the market index at the release commit, then commit it:

   ```sh
   SHA=$(git rev-list -n1 v0.0.2)
   # edit market-index.json: versions = [{ version, publishTimestamp, source: { type: 'git', url, commit: SHA }, engines: {} }]
   git add market-index.json
   git commit -m "Point the market index at v0.0.2"
   git push origin main
   ```

6. Verify: `gh release view v0.0.2 --json assets`, and
   `gh api repos/juksentang/dsh-cf-access/contents/market-index.json`.

## Installing the release

```sh
dsh plugin --profile web add git+https://github.com/juksentang/dsh-cf-access.git
```

Pin a version when needed: append `#v0.0.2` to the git URL.
