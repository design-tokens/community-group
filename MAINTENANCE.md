# Maintenance

How this repository keeps its dependencies up to date, for the people who maintain it.

## How updates arrive

[Dependabot](https://docs.github.com/en/code-security/dependabot) opens pull requests:

- **Every Monday** for npm packages and GitHub Actions. Related packages are grouped, so that they are updated together. New versions wait for a week, and major versions for 30 days, so that others find the problems first.
- **As soon as possible** for security fixes. Dependabot can't fix every one of them: many are in packages we don't use directly, and have to wait until the package that needs them is updated.

The groups are set in [`.github/dependabot.yml`](.github/dependabot.yml), with comments that explain them.

Dependabot doesn't update Node.js or pnpm. To change the version of Node.js, update `.nvmrc`, `.devcontainer/Dockerfile` and the `@types/node` package together. To update pnpm, run `pnpm self-update latest`, which changes `package.json` and `pnpm-lock.yaml`.

Dependabot waits 7 days before it proposes a new release, because broken or malicious ones are usually found by then. Do the same when you upgrade by hand (the number is in minutes):

```sh
pnpm update -r --config.minimum-release-age=10080
```

Otherwise, Dependabot's own updates fail until the version you added is 7 days old. Only skip the wait for a security fix.

## What merges by itself

A Dependabot pull request merges without a maintainer only if all of these are true:

- The `CI passed` check succeeded, and `main` requires that check.
- Every package in it is an npm package with a minor or patch update.
- Every commit in it was made and signed by Dependabot.
- The site has no lost pages or links and the specs have the same text, compared with `main`.
- It doesn't have the `Do not merge` label.

A maintainer has to look at everything else:

- **Major updates.** Read the release notes and try the deploy preview.
- **Minor updates of 0.x packages**, such as `monaco-editor` or `sharp`. Before version 1.0, a minor update may break things.
- **GitHub Actions.** They can write to this repository, and workflows aren't allowed to merge changes to workflows.
- **Changes to what the site publishes.** The summary of the “Pull request CI” run lists them. If they're fine, merge the pull request.
- **Pull requests that somebody has pushed to.** To let one merge by itself again, comment `@dependabot recreate`, which removes the added commits.

When a pull request is left open, the reason is in the summary of its “Pull request CI” run, in the Actions tab.

While a major update of a package is available, Dependabot stops proposing minor and patch updates for that package. If you don't want the major update yet, comment `@dependabot ignore this major version` on its pull request.

Pull requests are tested with the `main` of that moment. When several merge on the same day, nobody has tested them together, until the production check does.

The rules are in the last two jobs of [`.github/workflows/pr.yml`](.github/workflows/pr.yml).

## How to stop it

- **For one pull request:** add the `Do not merge` label.
- **For all of them:** in the branch protection settings for `main`, remove `CI passed` from the required checks. Pull requests still arrive and CI still runs, but nothing merges by itself.

## Repository settings

These can only be changed by an administrator, in the repository settings on GitHub.

| Setting                                                  | Needed for                                                                  |
| :------------------------------------------------------- | :-------------------------------------------------------------------------- |
| `main` requires the `CI passed` status check             | Automatic merging. Without it, nothing merges by itself.                    |
| `main` doesn't require an approval                       | Automatic merging. If it does, GitHub refuses the merge, which is harmless. |
| “Allow squash merging” is on                             | Automatic merging, which always squashes.                                   |
| Dependabot alerts and Dependabot security updates are on | Security fixes.                                                             |
| Actions can create pull requests                         | Automatic reverts. Without it, you get an issue with a link to the revert.  |

If you'd rather keep requiring an approval, approve the pull request and merge it yourself: approving it doesn't start the automatic merge again.

## When production breaks

After each merge, the “Production check” workflow ([`production.yml`](.github/workflows/production.yml)) waits for Netlify to publish the change, then opens every page of [designtokens.org](https://www.designtokens.org/) in a browser. If that fails twice in a row, it opens:

- **A pull request that reverts the change**, if the only change since the site last worked is a Dependabot update. It’s never merged automatically.
- **An issue** in all other cases, with what failed and the commits that may have caused it. Close it once the site works again.

Then, or if somebody reports that the site is broken:

1. **Restore the site.** In the list of deploys on Netlify, select “Lock to stop auto publishing”, then publish the last deploy that worked. Without the lock, the next merge would publish the broken version again.
2. **Revert the change.** Merge the revert that the workflow opened. If there is none, use the “Revert” button on the pull request that broke the site.
3. **Publish again.** On Netlify, unlock auto publishing, then publish the deploy of the revert.
4. **Stop the update from coming back.** Add the version to `ignore` in `dependabot.yml`, with a comment that says why and when to remove it.
5. **Add a check**, as explained below.

## Every regression gets a check

CI only protects what it checks. When something breaks and we know how to repeat it, the fix includes a check that fails without the fix: in [`scripts/site-check`](scripts/site-check), or a test. That check stays, and we add a row to this table.

| Broken since             | What broke                                                                                                             | Cause                                                                                                                                                     | Fixed in                                                                                                                                                                                                | Check                                                                 |
| :----------------------- | :--------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------- |
| April 2026               | The playground’s editors lost their styles and couldn’t be read, for over two weeks. CI was green.                     | The update of Astro from 5.16 to 5.18 ([#402](https://github.com/design-tokens/community-group/pull/402)) dropped the editor’s stylesheet from the build. | [#405](https://github.com/design-tokens/community-group/pull/405)                                                                                                                                       | The editors have a background, and their code starts at the top.      |
| November 2025 or earlier | The RSS feed was empty.                                                                                                | It read a content collection that doesn’t exist, which is only a warning in Astro.                                                                        | [#466](https://github.com/design-tokens/community-group/pull/466)                                                                                                                                       | The feed lists the same posts as the blog page.                       |
| October 2025             | Nobody could type “/” in the search, nor (since December) in the playground’s editors: it opened the search instead.   | The search shortcut also reacted to keys pressed while typing.                                                                                            | [#475](https://github.com/design-tokens/community-group/pull/475)                                                                                                                                       | A text with “/” can be typed in both, and “/” still opens the search. |
| April 2026               | In the playground, the cursor jumped to the start of the file after a valid edit.                                      | The code that replaced the editor’s library in [#405](https://github.com/design-tokens/community-group/pull/405) loaded the file again after each edit.   | [#476](https://github.com/design-tokens/community-group/pull/476)                                                                                                                                       | Text typed in a description stays together.                           |
| January 2026             | The table of contents of the published Resolver report missed the `$schema` section and gave `$defs` the wrong number. | [#356](https://github.com/design-tokens/community-group/pull/356) added the section to the page by hand, and not to its table of contents.                | [#458](https://github.com/design-tokens/community-group/pull/458)                                                                                                                                       | The table of contents of each published report matches its sections.  |
| October 2025             | Over 30 JSON examples in the published reports were invalid.                                                           | No test read them.                                                                                                                                        | [#478](https://github.com/design-tokens/community-group/pull/478), [#457](https://github.com/design-tokens/community-group/pull/457), [#481](https://github.com/design-tokens/community-group/pull/481) | The JSON examples of the published reports match the schemas.         |
