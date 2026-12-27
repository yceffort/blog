---
title: 'A Tool for Merging a Flood of Security Patches with <em>Minimal Attention</em>'
tags:
  - npm
  - security
  - ai
  - oss
  - code-review
published: true
date: 2026-12-23 15:31:00
description: 'GitHub has published 4,061 npm security advisories in 2026, more than six times the 2025 total. There are far too many versions to bump and only so much attention to give each PR, so I built bumplens. This post covers what I struggled with over eight releases and how much is actually left for a person to check.'
art:
  undraw: code-inspection
---

GitHub published 436 security advisories for npm packages in 2024 and 632 in 2025. In 2026 the count had reached 4,061 by December 23.[^1] Security alerts for this blog's repository also grew, from 19 in 2025 to 191 in 2026. The number of packages in the lockfile went down over the year, from 1,131 to 991, yet the alerts grew tenfold.

Clearing an alert means bumping a version, and every bump asks a person to make the same call. Is this PR safe to merge? Once or twice a month, you can read the release notes and search your own code. With this many versions to bump, you cannot give every PR that much attention. You end up either merging without reading, or putting it off until you have time to read.

I built [bumplens](https://github.com/yceffort/bumplens) so that a person can merge dependency PRs with minimal attention. The tool finds the differences between two versions and picks out the changes that touch our code, and the goal is that a person only has to check the few things listed in the PR comment. For a security patch to the image library sharp, for example, there were three things to check: build the thumbnails with both versions and compare them, see whether the background colors match, and make sure no vulnerable version is still installed separately. That takes a very different amount of attention from reading all the changed code. But this blog also uses sharp to generate OG images, and checking those was not among the three.

I started on November 26 and have shipped eight releases so far. This post first looks at three cases where the report points at changes that a type check cannot reveal. After that it covers what I struggled with in pursuing this goal and how I decided, how much is actually left for a person to check, and what got missed while I was relying on the tool.

## Table of Contents

## It is a security patch, so why not merge it right away

| Year              | Published npm advisories | High or above | Alerts for this blog |
| ----------------- | ------------------------ | ------------- | -------------------- |
| 2024              | 436                      | 194           | 22                   |
| 2025              | 632                      | 308           | 19                   |
| 2026 (to Dec. 23) | 4,061                    | 2,108         | 191                  |

The busiest month of 2026 was March, with 666 advisories. Even the quietest month, November, had 128, which is more than the 99 of the busiest month in 2025.

It seems like a security patch should be merged without a second thought, but a version bump brings in other changes along with the fix. According to an example report from November 29, moving axios from 1.16.0 to 1.21.1 resolves 20 known vulnerabilities. Over the same range, the way the `NO_PROXY` environment variable is interpreted, the rule for stripping trailing slashes from `baseURL`, and whether `error.cause` is enumerable all change too.[^2] Patch releases are no different. Going from fastify 5.12.4 to 5.12.8 resolves 2 vulnerabilities, and it also brings a change that responds with 500 when neither `statusCode` nor `status` on an error is between 400 and 599.[^3] Removing a vulnerability can change your error responses.

Merging security patches automatically is not comfortable either. This May, versions of 42 TanStack packages containing malicious code were published to npm, and it took about 26 minutes for them to be discovered. In [the post I wrote at the time](/en/2026/05/tanstack-npm-supply-chain-attack), I recommended a setting that holds off installing freshly published versions for a few days. On the other hand, a problem that allows remote code execution, like last December's [React vulnerability](/en/2025/12/nextjs-react-security-vulnerability), is hard to sit on for days. There are reasons to bump quickly and reasons not to rush, at the same time, so in the end each PR needs its own decision.

A type check and a build are a given. Run both in CI on every dependency PR, and do not merge if either fails. Adding a dependency review tool without them gets the order wrong, and bumplens does not replace them. The decisions in this post come after the type check and the build have passed. When the range of values a function accepts changes but the type stays the same, or when the same code produces a different image, the change can pass both.

The PR does not show everything you need for the decision. Dependabot attaches release notes and a commit list to the description, but how the published code actually changed, and whether our code uses that part, you have to find yourself. Of the 191 alerts this blog received this year, 140 came from transitive dependencies that are not listed in `package.json`. You keep reading release notes for packages whose names you have never seen, looking for anything that concerns you. Most of a person's attention goes here, and this is the part a tool can take over.

## Three changes that passed the type check

I picked three packages where I ran into this kind of change in a real upgrade. I found the axios change by reading the report, while the changes in `@vitejs/plugin-react` and zod were missed by the tool at first and only found after I fixed it. I cannot publish company code or the reports from that time, so I built small examples that use the same packages and analyzed them again. The quoted parts are the verdict and the checks exactly as they appear in the comments bumplens left.[^4]

### axios 1.12.0 → 1.23.0

This is `src/upstream.ts`, which calls another API from a Node server and turns failures into status codes. Bumping to this version resolves 33 known vulnerabilities.

```ts
import axios from 'axios'

export const upstream = axios.create({
  baseURL: process.env.UPSTREAM_URL ?? 'http://127.0.0.1:4000/v1',
  timeout: Number(process.env.UPSTREAM_TIMEOUT ?? 3000),
  headers: {'X-Client': 'orders-bff'},
})

export function toStatus(error: unknown) {
  if (!axios.isAxiosError(error)) return 500
  if (error.response) return error.response.status
  if (error.code === 'ECONNABORTED') return 504
  return 502
}
```

Here is the comment from bumplens.

> **Verdict**: 🟡 review. First check that no `upstream` call is missing a `url` and that the proxy settings in the deployment environment are fine. If the timeout test also returns 504, you can merge without changing any code.
>
> **Before merging, check**
>
> 1. **Check whether any `upstream` call is sent without a `url`**: the instance at `src/upstream.ts:3` is exported and used from other files, so the scan did not catch the actual calls. If a call omits `url` or passes a variable that may be empty, it can now be rejected with `ERR_INVALID_URL`. That error has no response, so it matches neither the branch at `src/upstream.ts:11` nor the one at `src/upstream.ts:12`. Search for `upstream(`, `upstream.request`, `upstream.get` and so on, and check the `url` argument. Evidence: `src/upstream.ts:3`, `src/upstream.ts:11`, `src/upstream.ts:12`, CHANGELOG.md 1.22.0
> 2. **Check the upstream connection path in deployments that have proxy environment variables**: whether requests to the address at `src/upstream.ts:4` go through a proxy is now decided by code built into axios. If the deployment has `HTTP_PROXY`, `HTTPS_PROXY` or `NO_PROXY`, requests may leave by a different route than before and fail to connect. Check the settings in the deployment environment with `env | grep -i proxy`, and if any are set, see in staging whether upstream requests take the intended route. If none are set, you can skip this. Evidence: `src/upstream.ts:4`, `lib/adapters/http.js:1-5` (partly seen), `package.json dependencies.proxy-from-env`, [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), CHANGELOG.md 1.22.0
> 3. **Test that timeouts are still converted to 504**: `src/upstream.ts:12` turns only `ECONNABORTED` into 504. Start one server that sends its response headers late and another that stalls while sending the body, and check that `error.code` is `ECONNABORTED` for each. With the `fetch` adapter it is always `ETIMEDOUT`, which does not match this branch. If `UPSTREAM_TIMEOUT` at `src/upstream.ts:5` is negative, such as `-1`, every request fails with a timeout right away, so check the configured value too. Evidence: `src/upstream.ts:12`, `src/upstream.ts:5`, CHANGELOG.md 1.22.0, [v1.23.0](https://github.com/axios/axios/releases/tag/v1.23.0), `lib/defaults/transitional.js:4-11`
> 4. **Check whether `params` uses arrays or keys with brackets**: if an `upstream` call sends `params` containing brackets, they become `%5B` and `%5D` in the query string. This is fine if the server decodes the query, but it breaks if you build a signature or cache key from the raw URL, or if a test mock compares the URL string as is. Search for `params` in `upstream` calls and run the related tests. Evidence: `src/upstream.ts:3`, `lib/helpers/buildURL.js:2-10` (partly seen)

These are the results of running checks 1 and 3 on both versions.

| What was checked                            | 1.12.0 | 1.23.0  |
| ------------------------------------------- | ------ | ------- |
| Type check                                  | passes | passes  |
| Check 1: call without a `url`               | works  | works   |
| Check 3: server that never responds         | 504    | 504     |
| Check 3: server that stalls during the body | 502    | **504** |

Check 3 showed a change in behavior. When the body stalls partway, the error code went from `ERR_BAD_RESPONSE` to `ECONNABORTED`.[^5] It is a bug fix, but if your service has different alerts for 502 and 504, or retries only on timeouts, you need to know before merging. Check 1 turned out to be unnecessary, since nothing breaks when `baseURL` is set.

### @vitejs/plugin-react 4.2.1 → 5.1.1

This is a monorepo where the app uses React 18.3.1 and a UI package in the same repository uses React 18.2.0. `vite.config.ts` just calls `react()` with no options.

> **Verdict**: 🟡 review. If Node satisfies `^20.19.0 || >=22.12.0` in every environment, only one copy each of `react` and `react-dom` is installed, and the dev server and the build run normally, you can merge without changing any code.
>
> **Before merging, check**
>
> 1. **Check that the Node versions in CI, deployment and local environments are in the new range**: Node must satisfy `^20.19.0 || >=22.12.0` in every environment that runs the plugin. If Node 18 or a 22.x below 22.12 is still around, installing or loading the Vite config may fail. Run `node -v` in each environment and check the Node version in the CI config and Docker images. Evidence: `package.json engines.node`, [plugin-react@5.0.0](https://github.com/vitejs/vite-plugin-react/releases/tag/plugin-react%405.0.0), `vite.config.ts:5`
> 2. **Check that only one copy each of `react` and `react-dom` is installed**: `react()` no longer dedupes the two packages. If several copies are installed because of a monorepo or linked packages, React may be loaded twice and hook calls may fail. Check with `npm ls react react-dom` or the equivalent command in your package manager, and if there are duplicates, align the versions or add them to `resolve.dedupe` yourself. Evidence: `vite.config.ts:5`, `dist/index.js:109-385` (partly seen), [plugin-react@5.0.0](https://github.com/vitejs/vite-plugin-react/releases/tag/plugin-react%405.0.0)
> 3. **Check that the config importing the plugin can read an ESM-only package**: if the file that imports the plugin is loaded as CJS, or TypeScript uses a `moduleResolution` that does not resolve `exports`, the module or its types may not be found. With the upgrade in place, run the dev server and `vite build` once each, and if the file is covered by type checking, run `tsc --noEmit` too. Evidence: `vite.config.ts:1`, `package.json type`, `package.json main`, `package.json types`, `package.json exports["."]`
> 4. **Check the `jsxImportSource` value in tsconfig**: `react()` is called without options, so the new inference rule applies. If tsconfig has no `jsxImportSource`, or it is `react`, nothing changes. If it has another value, JSX may be transformed to use that package's runtime, so check that the value is intended, and if not, set the `jsxImportSource` option explicitly. Evidence: `vite.config.ts:5`, [plugin-react@5.0.1](https://github.com/vitejs/vite-plugin-react/releases/tag/plugin-react%405.0.1), `README.md:3-133`

Running the command from check 2 shows two copies of React.

```text
$ npm ls react react-dom
├─┬ react-dom@18.3.1
│ └── react@18.3.1 deduped
├── react@18.3.1
└─┬ ui@1.0.0 -> ./packages/ui
  └── react@18.2.0
```

If you upgrade in this state, the type check and the build succeed but nothing appears on screen. Adding `react` and `react-dom` to `resolve.dedupe`, as the report suggests, brings it back.

| What was checked | 4.2.1  | 5.1.1                                                             | 5.1.1 with `resolve.dedupe` added |
| ---------------- | ------ | ----------------------------------------------------------------- | --------------------------------- |
| Type check       | passes | passes                                                            | passes                            |
| Build            | passes | passes                                                            | passes                            |
| Screen           | normal | **blank** (`Cannot read properties of null (reading 'useState')`) | normal                            |

### zod 3.23.8 → 4.6.7

This is `src/schema.ts`, which validates order cancellation requests.

```ts
import {z} from 'zod'

export const cancelOrderSchema = z.object({
  orderId: z.string().uuid(),
  reason: z.string().min(1).max(200),
  notifyEmail: z.string().email().optional(),
})

export type CancelOrder = z.infer<typeof cancelOrderSchema>
```

> **Verdict**: 🟡 review. Do not merge right away. First check that samples of real order IDs and emails validate the same way on both versions. If the handling of failure responses and `tsc --noEmit` are also fine, you can merge.
>
> **Before merging, check**
>
> 1. **Check that real `orderId` and `notifyEmail` values still pass**: `z.string().uuid()` and `z.string().email()` now run on the Zod 4 implementation, and the evidence does not confirm that the two validators apply the same criteria. If the criteria are stricter, cancellation requests for existing orders may be rejected. Put samples of order IDs and emails from production data through `safeParse` on both versions and compare the results. Evidence: `src/schema.ts:4`, `src/schema.ts:6`, [v4.0.1](https://github.com/colinhacks/zod/releases/tag/v4.0.1), [v4.4.0](https://github.com/colinhacks/zod/releases/tag/v4.4.0)
> 2. **Check the code that handles `cancelOrderSchema` validation failures**: the scan shows no other file that imports this schema and calls `parse` or `safeParse`. The notes record a change to the issue object for length checks, so if you expose or compare error messages or issue fields in responses, the results may differ. Search for uses of `cancelOrderSchema` and compare the failure responses for an empty `reason` and a 201-character `reason`. Evidence: `src/schema.ts:5`, `src/schema.ts:3`, [v3.25.50](https://github.com/colinhacks/zod/releases/tag/v3.25.50), [v3.25.69](https://github.com/colinhacks/zod/releases/tag/v3.25.69), `zod: z changed`
> 3. **Check that TypeScript is 5.0 or later and that the type check passes**: the minimum TypeScript version went up to 5.0, and the `CancelOrder` type is inferred from the new type definitions through `z.infer`. Compilation may fail on a lower version. Check the version with `npx tsc --version` and run `npx tsc --noEmit`. Evidence: [v3.24.1](https://github.com/colinhacks/zod/releases/tag/v3.24.1), `src/schema.ts:9`

These are the results of putting IDs through `safeParse` on both versions, as check 1 says.

| `orderId`                              | 3.23.8 | 4.6.7                         |
| -------------------------------------- | ------ | ----------------------------- |
| `3f2b8c1e-6a4d-4e2b-9c1f-0a1b2c3d4e5f` | passes | passes                        |
| `12345678-1234-1234-1234-123456789012` | passes | **rejected** (`Invalid UUID`) |

If any order ID you stored in the past looks like the second one, that order can no longer be cancelled after the upgrade. The type check passes on both versions. The TypeScript 5.0 in check 3, however, is not accurate. I come back to this [later](#files-it-found-but-did-not-pass-on).

### Running it only on major updates

At work, we run bumplens only when the major version changes. Analyzing every PR with an LLM would cost more tokens than we were comfortable with, so we took a cautious approach for now and started with major updates, which are the most likely to contain incompatible changes. PRs that bump only a minor version, like the axios case above, are not analyzed under this setup.

## Collect evidence with code, leave only interpretation to the LLM

The first thing to decide was how much to hand to the LLM. If you give the LLM tools to read and search the repository and let it investigate on its own, there is little code to write. If you collect the necessary information with code first and ask the LLM only once, there is a lot to build yourself.

| Approach                                               | Advantages                                                         | Disadvantages                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| The LLM investigates with tools                        | Little code to write, flexible                                     | Number of calls, cost and scope of investigation differ every time |
| Code collects the evidence, the LLM only interprets it | Cost is predictable, and the collected evidence can be shown as is | You have to build the collection code yourself                     |

I chose the second.[^6] For a tool that judges whether to merge, results are hard to trust if the evidence differs every time you analyze the same PR. If you cannot trust it, a person has to check everything again from scratch, and there is no point in using the tool. Size was also a problem. `next@16.0.0` unpacks to about 139MB and 7,368 files. Whichever approach you take, the scope has to be narrowed before anything is shown to the LLM, and that work makes up the largest part of this tool.

So bumplens collects four things without an LLM.

- Differences in files and type declarations, from downloading and comparing the two versions' tarballs as published to npm
- Vulnerabilities that are resolved and newly introduced, looked up in OSV, a vulnerability database
- The parts of the repository's release notes and CHANGELOG that fall between the two versions
- For direct dependencies, the places in our code that import and call the package

The LLM takes this evidence and sorts out what changed and what needs checking. Its answer is not used as is, either. If the type declaration of a function we use has changed and the rules therefore say "review", the final verdict stays "review" even if the LLM answers that it is safe.[^7] Each check has to carry the numbers of the code changes, release notes and usage sites it is based on, and a check that does not cite a single number that actually exists is thrown away.[^8]

## I already know about the vulnerabilities

The report from the first version built this way (0.0.2) showed vulnerabilities in detail. It used tables and diagrams to show how many were resolved and how many remained, how severe they were, and, for transitive dependencies, the path they came in through.

But when I actually read it, what I wanted to know was not there. I already know about the vulnerabilities. That is why I am bumping the version. What I wanted to know was what changes inside when the version goes up, and the report barely explained that. It made me read in detail what I already knew, and left me to look up what I actually needed.

When I looked for the cause, I found that the LLM was not receiving a single line of changed code. To limit cost, the evidence passed to the LLM was capped at 40,000 characters per package. For axios 1.11.0 to 1.12.0, the tool had collected changes from 16 files including the README, 53,423 characters in all, but it was set up to drop these changes first, one by one, when the cap was exceeded, so all 16 were dropped.[^9] It kept the list of vulnerabilities and issues and threw away the most important evidence. I reserved half of the prompt for code changes first, and had the LLM write the previous behavior, the new behavior, the conditions it applies under, and the evidence for each change.

That was not the end of it. Code changes were now being passed on, but only the first change in each file. In large files such as `http.js` and `fetch.js` in axios, the first change was in the import statements. For 1.16.0 to 1.21.1, 5 of the 19 files passed on showed only import lines. The result changed once I took one change at a time from every file in turn and pushed import-only changes to the back.[^10]

| axios 1.16.0 → 1.21.1                      | Before the fix       | After the fix         |
| ------------------------------------------ | -------------------- | --------------------- |
| Files whose changes were passed on         | 19, 8,235 characters | 46, 20,752 characters |
| Files showing only import lines            | 5                    | 1                     |
| Explained changes that were backed by code | 8 of 12              | 11 of 12              |

Once I could see what had changed, the next question came up. So is our code all right? At first the tool only found the imported names and calls made directly on them, such as `axios.get()`. That meant `app.get()` after `const app = Fastify()`, or `reply.trailer()` inside a callback, was invisible. I made it follow values that come from the package within a file and collect the calls, and mark for each change whether it applies to our code. Finally, I changed the order of the report. If you have to read everything that changed before you know what to do, the report does not save any attention. So whether it is fine to upgrade and what to check go at the very top, and there are never more than five things to check. An example PR that moves axios from 1.16.0 to 1.21.1 gets a comment like this.[^11]

> **Verdict**: review. Compare the error log and the `cause` message using a failing request, and if the type check passes you can merge as is. If the deployment uses proxy environment variables, check a staging request first.

The example app logs errors with `JSON.stringify(error)`, and in the new version `error.cause` is not enumerable, so the log contents may change. That is why it says to send a request that fails on purpose and compare the logs before and after the upgrade.

## The same PR gets different answers

Even with the evidence fixed, the LLM's answer varies a little from run to run. To know how much variation is acceptable, I needed something to compare against. I saved the evidence for the axios and fastify upgrades to files, wrote down what a correct answer should contain, ran the same prompt several times and graded the results. I decided on the expected answers by reading the release notes and the published code, without looking at answers the LLM had written earlier.

Grading showed that the "may break existing code" mark was swinging widely. People read this mark first, so if it is wrong, attention goes to checks that are not needed. Out of three analyses of fastify, one had 0 marks and another had 5. The changes the LLM found were almost the same, and what differed was whether it considered them breaking. The instructions only said "if code that uses the package behaves differently". The problem was that they did not say whose code, or how far "differently" goes. I listed the cases that count, such as new errors, rejected inputs and changed defaults.[^12]

| Case (3 runs each) | Marks per run, before the fix | After the fix |
| ------------------ | ----------------------------- | ------------- |
| axios, English     | 1                             | 5-6           |
| axios, Korean      | 2-5                           | 4-6           |
| fastify, English   | 3-5                           | 4             |
| fastify, Korean    | 0-5                           | 4-5           |

It was not just that the counts became more alike. Across six analyses of axios, the `baseURL` change differed from the expected answer three times and the `NO_PROXY` change twice, and after the fix both were right every time. The `error.cause` change had been wrong all six times and only came down to four. I did not add more rules just to get this one right.

Grading also turned up another problem. The check to compare logs from `JSON.stringify(error)`, which we saw above, was missing all six times at first. The collected code included that line, but only the first three lines were kept when it went into the prompt. When I raised that to six lines, the check appeared all six times.[^13] This is when I learned that if the LLM's answer falls short, you should look at what you passed to it before looking at the model or the instructions. I ran into the same kind of problem twice more, as described below.

## Who tells you about a suspicious package

While preparing 0.1.0 I noticed something odd. Even if a new version added an install script, changed its repository URL, and was published that same day, the final verdict was "safe" as long as the LLM said so. If a tool is built so that people look at less, it must always tell them about the things they have to look at. Otherwise it leads people to merge even malicious versions without paying attention.

I made an added or changed install script, and a changed repository URL, raise the verdict to "review" regardless of the LLM's answer. This also applies to packages our code does not use directly, because an install script can run at install time even for a package our code never imports. Since version 10, pnpm runs scripts only for packages you have allowed, but for a package that is already allowed the situation is the same.[^14]

I considered adding recently published versions to the same rule, but did not. The value changes on its own as time passes, so the verdict for the same PR would change from day to day, and pnpm's `minimumReleaseAge` already blocks installing freshly published versions at an earlier point. Dependabot has a cooldown too, but it does not apply to security updates. This tool only shows how many days have passed since publication.

Checking only the packages whose version changed was another gap. A package that newly comes in with an upgrade has no previous version to compare against, so the tool just listed its name and moved on. Even when I added `request@2.88.2`, which is deprecated and has vulnerabilities, the summary said "no packages were analyzed". Since 0.2.0, newly added packages are also checked for known vulnerabilities, deprecation and install scripts.[^15]

## Not every package needs to go to the LLM

Another concern was that my LLM quota was not generous. I built just the prompts for a repository that bumped 6 direct dependencies at once, and the 20 packages to analyze came to 832,057 characters in total. Of that, 69% was prompts for transitive dependencies.[^16]

The contents made it look even more wasteful. Of the 20 packages, 12 were per-platform binary packages such as `@esbuild/aix-ppc64`. The only changed files were the binary and `package.json`, yet every prompt contained the same esbuild release notes, and these 12 made up 58% of the total. After picking the direct dependencies, the tool filled the remaining slots by size of change and then by name, so these packages starting with `@` were picked first, and `esbuild` itself, which has an install script, was pushed down the order and never analyzed.

I changed two things. Per-platform binaries that come in with another package, like `@esbuild/aix-ppc64`, are not analyzed at all, not even for vulnerabilities, and are only shown in a list. I decided that analyzing `esbuild` itself, which changes along with them, is enough. I also separated the rule-based checks from the questions to the LLM. Vulnerabilities and install scripts are checked for every package under analysis. The number to ask the LLM about can be set separately, and they are picked in this order: direct dependencies our code imports, the remaining direct dependencies, then transitive dependencies.[^17]

The amount for a person to read was worse. A tool built to save attention left a 59,299-character comment on a PR in that same repository. For 15 of the 20 packages, it was a long way of saying "nothing to check was found".[^18] The details for fastify, which actually needed review, were cut because of the comment length limit. I changed it to collapse packages that have no interpretation from the LLM, no checks found by the rules and no CHANGELOG entries. Deciding what not to analyze and what not to show mattered as much as making it analyze more.

## Could a big upgrade be split into several questions

The `@vitejs/plugin-react` change described above was missed at first. That was in December, during a real upgrade from 4.2.1 to 5.1.1. The upgraded app ended up using two different copies of React together, and I fixed it by adding `resolve.dedupe: ['react', 'react-dom']` myself. The report analyzing that upgrade did not contain the word `dedupe` even once.[^19]

The change was not hidden. It has its own heading in the 5.0.0 release notes.[^20]

> `react` and `react-dom` is no longer added to `resolve.dedupe` automatically

The reason the tool failed to read the release notes was the tag name. The code at the time only recognized tags with the full package name, like `@vitejs/plugin-react@5.0.0`, and tags like `v5.0.0`.[^21]

```ts
const candidate = tag.startsWith(`${name}@`)
  ? tag.slice(name.length + 1)
  : /^v?\d/.test(tag)
    ? tag.replace(/^v/, '')
    : null
```

The Vite team's repository uses `plugin-react@5.0.0`, without the scope, as the tag. It matches neither condition, so the tool treated it as having zero release notes. I fixed this right away in 0.2.1 by recognizing tags without the scope as well.

But if the change had not been written in the release notes, it would still have been missed, because `dedupe` was missing from the code changes too. In 5.x the bundle file changed from `index.mjs` to `index.js`, so it showed up as one file deleted entirely and another added entirely. Only the beginning of each file was passed to the LLM, and the line with `dedupe` came after that.

If the problem is that the evidence for a big upgrade does not fit in 40,000 characters, why not split it and ask several times? I worked it out using the prompt for moving vite from 5.4.11 to 7.2.4.[^22] The evidence that could be split was 34,868 characters, and the instructions, usage sites and vulnerability list that would have to be resent with every split were 11,793 characters. Cost is not the only issue. Which change matters most, and whether a later version reverted a change from an earlier one, can only be known by looking at the whole, so you need yet another call to merge the separate answers.

Sending more at once was also an option. The 40,000 characters is a number I chose for cost, so it can be raised. But looking again at how `dedupe` was missed, the problem was how things were selected rather than how much. The tool was passing on both `index.cjs` and `index.mjs`, which have the same content. Even if the two renamed files were paired and compared, two large changes at the front nearly filled the 8,000 characters allotted to one file, so it never got to `dedupe`, the sixth change. Another file that had been added entirely also took 7,970 characters first. So I left the cap alone, paired files where only the extension changed to find the lines that actually changed, and included identical content only once. Overly large changes and files that were added or deleted entirely were moved to the back.[^23]

These are the results after both fixes were in. I analyzed a minimal Vite project with the same versions installed 3 times each, and counted it as mentioned if it appeared in any one of the LLM's change summary, checks or recommendation.

| bumplens           | Release notes read | `dedupe` in the code changes passed on | Times `dedupe` was mentioned |
| ------------------ | ------------------ | -------------------------------------- | ---------------------------- |
| 0.2.0 (before fix) | 0                  | no                                     | 0 of 3                       |
| 0.3.1 (after fix)  | 19                 | yes                                    | 3 of 3                       |

After the fix, all three runs said to check that only one version of `react` and `react-dom` is installed, and to add them to `resolve.dedupe` yourself if there are duplicates. That is the same as how I actually fixed it.

There is also something I left unfixed. When other code files have changed, changes to bundles are not passed on, but in vite most of the actual implementation is in bundles. Even if I changed it to pass bundles on, the 5 bundle files in 5.4.11 became 12 files with different names in 7.2.4, so they cannot be paired by name.[^24] The contents would have to be compared, which makes the implementation bigger and the analysis slower. I decided to build it when a change missed because of this limit is actually confirmed, and only left an issue open.

## Files it found but did not pass on

`uuid()` in zod was also missed at first, and I found out while writing this post. When I moved zod from 3.23.8 to 4.6.7 in a Next.js app I maintain, I had to change one line of code.

```diff
-z.string().uuid()
+z.guid()
```

In zod 4, `uuid()` checks strictly against the UUID specification (RFC 9562).[^25] For example, `3f2b8c1e-6a4d-4e2b-1c1f-0a1b2c3d4e5f` does not follow the specification because its fourth group starts with `1`. It passes in 3.23.8 and fails in 4.6.7. With `z.guid()` you can keep accepting values like this. The type of the validated value is `string` in both versions, so a type check is unlikely to find the difference. If any IDs created in the past look like this, requests using them may fail after you deploy.

I analyzed the commit right before the upgrade three times with 0.3.1. All three said "review", and the checks looked reasonable: run a type check, compare the results of `error.flatten()`, check the TypeScript version. But `uuid()` was missing all three times.

This app has 13 files that use zod, and `uuid()` is called in only one of them. bumplens found all 13 but passed only 10 to the LLM, and the file that calls `uuid()` was 13th by name. When there are a lot of release notes and changed code, as with zod, the content is reduced in stages until it fits the cap, and the last stage that reduces usage sites looked like this.[^26]

```ts
if (evidence.usage.sites.length > 10) evidence.usage.complete = false
evidence.usage.sites = evidence.usage.sites.slice(0, 10)
for (const site of evidence.usage.sites) keepCalls(site, 6)
```

It keeps the first 10 usage sites, and 6 calls for each. In this app, one usage site corresponds to one file. While the files at the front showed `z.object()` and `z.string()` over and over, `uuid()`, called in just one file, was dropped because it came later. Again the problem was how things were selected rather than how much. Keeping up to 20 files would solve it for this app, but the same thing would happen in a project with 30 files that use zod. In 0.3.2 I left the count alone and changed the order. First it keeps the calls that show different methods within each file, and then it picks files one at a time, each time taking the one that shows the most names not in the files already picked.[^27]

| bumplens           | Files passed on | Release notes passed on | Method names passed on | Times `uuid()` was mentioned |
| ------------------ | --------------- | ----------------------- | ---------------------- | ---------------------------- |
| 0.3.1 (before fix) | 10              | 88                      | 16 of 26               | 0 of 3                       |
| 0.3.2 (after fix)  | 10              | 87                      | 26 of 26               | 3 of 3                       |

The check after the fix says to put real IDs from the database through `safeParse` on the new version. It also explains that the evidence does not say how the validation criteria changed, so it does not go as far as telling you to switch to `z.guid()`. But if the IDs you test include one that the new version rejects, running this check will reveal it.

The cap is unchanged, so showing more of one thing means something else drops out. I looked for packages whose usage sites get cut in 38 repositories on my machine, found 114, and compared them before and after the fix. 2,219 names that had not been passed on before were now included, and 232 names that had been passed on were dropped.[^28] It is still true that the tool cannot show the LLM every usage site.

Whether the evidence behind a check is right also has to be examined separately. This zod report said to check that TypeScript is 5.0 or later, and the evidence was a commit title in the zod 3.24.1 release notes.[^29] The 4.6.7 documentation says it is tested against 5.5 and later, and that older versions are not officially supported.[^30] Code can check whether an evidence number really exists, but it cannot check whether that evidence is sufficient.

## How much is left for a person to check

How much attention this actually saves has to be checked against the PRs you normally receive. I skipped this when I released 0.2.0. So this time I analyzed 10 Dependabot PRs from this blog's repository, once each, with 0.3.1. They are the 5 most recent major updates, picked so that no package repeats, and 5 recently merged minor and patch updates to npm packages. For each PR I asked the LLM only about the one package being bumped, and the 10 transitive dependencies that changed along with them were checked only by the rules.

| Package                      | Version          | Verdict | Checks written by the LLM |
| ---------------------------- | ---------------- | ------- | ------------------------: |
| `mermaid`                    | 11.17.2 → 12.0.0 | review  |                         5 |
| `@opentelemetry/sdk-metrics` | 2.12.0 → 3.0.0   | review  |                         4 |
| `@babel/core`                | 7.29.7 → 8.0.9   | review  |                         3 |
| `markdown-it-cjk-friendly`   | 2.0.3 → 3.0.0    | review  |                         1 |
| `glob`                       | 13.0.6 → 14.0.3  | risky   |                         2 |
| `lefthook`                   | 2.1.14 → 2.2.2   | review  |                         2 |
| `@types/node`                | 26.2.0 → 26.6.6  | review  |                         1 |
| `@google-analytics/data`     | 7.0.0 → 7.3.0    | review  |                         0 |
| `remark-cjk-friendly`        | 2.3.1 → 2.3.3    | review  |                         1 |
| `sharp`                      | 0.35.4 → 0.35.5  | review  |                         3 |

Not one was judged safe. In 1 case (`@google-analytics/data`) the LLM answered that it was safe and the rules raised it to "review", and for the other 9 the LLM itself did not say safe. Ideally the tool would pick out PRs you can merge right away from the verdict alone, but it cannot do that yet.

On the other hand, there was little to check. The LLM wrote between 0 and 5 checks per PR, 22 across all 10. mermaid 12 has 1,243 changed files and `@opentelemetry/sdk-metrics` 3.0.0 has 896, and they have 5 and 4 checks. But 5 is the limit set in the tool, so when the limit is reached, as with mermaid, something may have been left out.

The "risky" for glob should not be taken at face value either. The reason was 3 vulnerabilities in the new versions of glob and of minimatch, which comes with it, and all of them were published after November 9, when the PR was closed.[^31] That verdict only came out because I analyzed an old PR now, so I did not count it as a success for the tool.

A small number of checks is no use if they are wrong. For the major update to mermaid 12, the report said the default layout engine and look change, and that you should set `layout: 'dagre'` and `look: 'classic'` to keep the existing appearance. That matches the settings I actually added when I moved to this version in September.[^32] For `@opentelemetry/sdk-metrics` 3.0.0, it said to check that `@opentelemetry/api` goes up to 1.10.x along with it. The PR's lockfile still had 1.9.1, and the build and lint had passed in that state. There were unnecessary checks too. For lefthook, it said to check the file list that `pre-push` jobs receive and the `trustPolicy` setting, and this repository has neither.

### Checking whether the sharp patch can be merged

sharp 0.35.5 is a security patch that fixes a vulnerability in librsvg, which renders SVG.[^33] This PR is the closest to what the tool was built for, so I followed the checks in the report myself.

1. **Compare SVG rendering.** The report said that since librsvg changed, images could come out different without any error, so build thumbnails with both versions and compare them. I built the 69 thumbnails for the posts and series that were in the repository at the time of the PR with both versions, and every file was identical.
2. **Compare background colors.** It said the native code that creates solid backgrounds had changed, with no mention in the release notes. The 7 background colors used for thumbnails were all the same too.
3. **Check the installed versions.** It said `next` also depends on sharp, so a vulnerable version could remain separately. The PR's lockfile had only 0.35.5. It also said to look at the libvips version if your environment builds sharp against a system-installed libvips, but I did not check this in the deployment environment.

This blog also uses sharp to convert WebP thumbnails to PNG when it generates OG images. bumplens found this usage site but did not include it in the checks. So I converted 70 WebP thumbnails with both versions and compared them separately, and the results were all identical.[^34] The image comparisons, too, were done on macOS rather than Linux, which is the deployment environment. Still, after going through the three checks in the report and the OG image conversion, I could decide that this PR was fine to merge. Even then, the verdict was still "review".

## Where to spend the attention you save

Looking back at the problems I fixed over the past month, many are alike. The tool collected code changes and then threw them all away, cut an important line because it kept only three, and lost `uuid()` because it picked files in name order. All of these came from collecting the necessary evidence and then failing to pass it to the LLM. The reports that missed `dedupe` and `uuid()` also read perfectly well. A report does not tell you what is missing from it.

So part of the attention you save should go to finding what is not in the report. Apart from running the checks, this means looking at whether the list covers every behavior in our code that must not change. As with comparing OG images separately for sharp, the simplest way is to search for the files that use the package and find usage sites the checks do not cover. For zod, you could put the IDs you have received so far into a test and run it before and after the upgrade. If any value fails only on the new version, a PR that just bumps the version cannot be merged. Transitive dependencies do not show up when you search your own code. bumplens does not look for usage sites of these packages either, and only shows which packages they came in through, so you need to check the code that uses the direct dependency on that path.

### Testing the tool on past PRs

You can find out what a tool misses by using past PRs. In both of the misses above, there was code I had fixed by hand during the upgrade, and I learned of the miss by comparing and seeing that the code was not in the report. If you have a commit that fixes a bug right after a dependency bump, it makes a good test question. If the fixed code is included in what gets analyzed, it is like showing the answer before giving the test, so analyze only up to the commit that bumps the version. For mermaid 12 in this blog, that means analyzing up to the commit that only bumped the version, and then checking whether the `layout` and `look` settings added in the next commit appear in the report. If you are adopting a dependency review tool or AI code review, I recommend analyzing a few PRs like this first. A warning to be careful with major updates is something you can give just from the version number. What to look at is whether running the checks in the report reveals the problem you actually had at the time.

### The remaining checks are for a person

Versions to bump keep piling up, and the attention a person can give does not grow. Using bumplens does not mean you can merge without looking at anything. The type check and the build have to pass in CI first. From there, the attention that went into reading hundreds of changed files and dozens of release notes can go into running a few checks and looking for usage sites they do not cover. What I struggled with over eight releases also came down to what to show a person and what not to show.

[^1]: On December 23, 2026, I used the [GitHub Advisory Database](https://github.com/advisories?query=type%3Areviewed+ecosystem%3Anpm) API to count reviewed advisories in the npm ecosystem by publication date. Malicious package reports are categorized separately and not included. The blog's alerts were counted with the Dependabot alerts API, and 189 of the 191 in 2026 are for advisories published in 2026. The 140 for transitive dependencies counts packages whose names were not in `package.json` on the day the alert was created. Dependabot classified 161 as transitive, but that includes alerts for `next` and `mermaid`, which are declared directly.

[^2]: [bumplens `v0.3.2` example report for axios 1.16.0 → 1.21.1](https://github.com/yceffort/bumplens/blob/v0.3.2/docs/examples/axios.ko.md) (in Korean)

[^3]: [bumplens `v0.3.2` example report for fastify 5.12.4 → 5.12.8](https://github.com/yceffort/bumplens/blob/v0.3.2/docs/examples/fastify.ko.md) (in Korean)

[^4]: I analyzed each package 3 times with 0.3.2 and included the first result. The comments were generated in Korean, and the quotes in this version are translations. The three changes discussed here also appeared as checks in both of the other reports. The examples were run on Node 24.20.0. The `@vitejs/plugin-react` example was built with vite 5.4.11 for both versions, and the screen was checked in jsdom rather than a browser.

[^5]: The "Node HTTP Adapter, Body Download Timeouts" entry in the [axios `v1.23.0` release notes](https://github.com/axios/axios/releases/tag/v1.23.0). It says code that checked the old error codes for a stalled body should check the timeout codes instead.

[^6]: [bumplens design document](https://github.com/yceffort/bumplens/blob/v0.3.2/docs/superpowers/specs/2026-11-26-bumplens-design.md) (in Korean)

[^7]: The rule that raises the verdict to "review" when a type declaration changes is in [bumplens `eab04871` `src/verdict.ts` L104-L109](https://github.com/yceffort/bumplens/blob/eab04871dbfa23dac9d3d6fd211a51019abb203d/src/verdict.ts#L104-L109), and the code that combines it with the LLM's verdict is in [L140-L160](https://github.com/yceffort/bumplens/blob/eab04871dbfa23dac9d3d6fd211a51019abb203d/src/verdict.ts#L140-L160)

[^8]: [bumplens `eab04871` `src/llm/parse.ts` L258-L264](https://github.com/yceffort/bumplens/blob/eab04871dbfa23dac9d3d6fd211a51019abb203d/src/llm/parse.ts#L258-L264)

[^9]: [Design document for the change-focused report](https://github.com/yceffort/bumplens/blob/v0.3.2/docs/superpowers/specs/2026-11-27-what-changed-design.md) (in Korean) and [bumplens PR #23](https://github.com/yceffort/bumplens/pull/23)

[^10]: [bumplens PR #27](https://github.com/yceffort/bumplens/pull/27)

[^11]: Following calls was added in [bumplens PR #28](https://github.com/yceffort/bumplens/pull/28), and the order was changed in [PR #29](https://github.com/yceffort/bumplens/pull/29). The quoted verdict is translated from the axios example report in footnote 2.

[^12]: [bumplens PR #31](https://github.com/yceffort/bumplens/pull/31). Answers from before and after the fix were graded with the same grader.

[^13]: [bumplens PR #30](https://github.com/yceffort/bumplens/pull/30)

[^14]: [bumplens issue #35](https://github.com/yceffort/bumplens/issues/35) and [PR #40](https://github.com/yceffort/bumplens/pull/40)

[^15]: [bumplens issue #44](https://github.com/yceffort/bumplens/issues/44) and [PR #64](https://github.com/yceffort/bumplens/pull/64). Newly added packages are shown as warnings in the summary box and do not get a verdict of their own. pnpm lockfiles have no install script information, so that item is only checked with npm lockfiles.

[^16]: [bumplens issue #43](https://github.com/yceffort/bumplens/issues/43) and [issue #42](https://github.com/yceffort/bumplens/issues/42)

[^17]: [bumplens PR #58](https://github.com/yceffort/bumplens/pull/58) and [PR #65](https://github.com/yceffort/bumplens/pull/65). The number is set with `--max-llm-packages`, and if it is not set, every analyzed package goes to the LLM.

[^18]: [bumplens issue #50](https://github.com/yceffort/bumplens/issues/50). This is the result of a run without an LLM. The conditions for collapsing are in [PR #69](https://github.com/yceffort/bumplens/pull/69).

[^19]: [bumplens issue #81](https://github.com/yceffort/bumplens/issues/81)

[^20]: [`plugin-react@5.0.0` release notes](https://github.com/vitejs/vite-plugin-react/releases/tag/plugin-react%405.0.0)

[^21]: [bumplens `00c74a03` `src/issues/github.ts` L147-L151](https://github.com/yceffort/bumplens/blob/00c74a03b100ece74ae8ef66d2a8add5d7c89e9d/src/issues/github.ts#L147-L151). The fix is in [PR #82](https://github.com/yceffort/bumplens/pull/82).

[^22]: [The comparison in bumplens issue #83](https://github.com/yceffort/bumplens/issues/83#issuecomment-7303290789)

[^23]: [bumplens PR #89](https://github.com/yceffort/bumplens/pull/89)

[^24]: [bumplens issue #92](https://github.com/yceffort/bumplens/issues/92)

[^25]: [zod `v4.6.7` `packages/docs/content/v4/changelog.mdx` L334-L341](https://github.com/colinhacks/zod/blob/v4.6.7/packages/docs/content/v4/changelog.mdx?plain=1#L334-L341). It says to use `z.guid()` if you also want to accept values that do not follow the specification. bumplens does not read this document, and the release notes only have a commit title saying that a mention of RFC 9562 was added.

[^26]: [bumplens `eab04871` `src/llm/prompt.ts` L720-L722](https://github.com/yceffort/bumplens/blob/eab04871dbfa23dac9d3d6fd211a51019abb203d/src/llm/prompt.ts#L720-L722). An earlier stage also reduces calls to 12 per file. Of the 26 names, 10 are lost: 2 at that stage, 2 including `uuid` when files are reduced to 10, and 6 when calls are reduced to 6.

[^27]: [bumplens issue #96](https://github.com/yceffort/bumplens/issues/96) and [PR #97](https://github.com/yceffort/bumplens/pull/97)

[^28]: I kept the rest of the evidence from the zod analysis, swapped in the usage sites from each repository, and compared the prompts without an LLM. I counted import paths, imported names, and the function and property names that appear in calls. Of the 114 packages, the number of names passed on increased for 106 and stayed the same for 8. For 48 packages, at least one name that had been passed on before was dropped.

[^29]: [zod `v3.24.1` release notes](https://github.com/colinhacks/zod/releases/tag/v3.24.1)

[^30]: [zod `v4.6.7` `packages/docs/content/index.mdx` L119-L121](https://github.com/colinhacks/zod/blob/v4.6.7/packages/docs/content/index.mdx?plain=1#L119-L121)

[^31]: [isaacs/node-glob GHSA-c6wh-w8c3-cv3g](https://github.com/isaacs/node-glob/security/advisories/GHSA-c6wh-w8c3-cv3g). The minimatch vulnerabilities are [GHSA-cf2h-pxjq-68xw](https://github.com/isaacs/minimatch/security/advisories/GHSA-cf2h-pxjq-68xw) and [GHSA-hqmv-qgp3-jx75](https://github.com/isaacs/minimatch/security/advisories/GHSA-hqmv-qgp3-jx75). Publication dates are based on the advisories in the original repositories.

[^32]: [yceffort/blog `4a915528`](https://github.com/yceffort/blog/commit/4a9155286bffd267d4b28e5a14f293e154038093). The commit that only bumped the version is the one right before it, `7a541a4b`.

[^33]: [GHSA-wq5f-xc86-pv6w](https://osv.dev/vulnerability/GHSA-wq5f-xc86-pv6w)

[^34]: The comparisons used the macOS (arm64) binaries. The conversion code is in [yceffort/blog `17cca0c6` `apps/blog/src/app/api/og/route.tsx` L55-L59](https://github.com/yceffort/blog/blob/17cca0c6941d6dedb75d98d78a96f725d3ed9a09/apps/blog/src/app/api/og/route.tsx#L55-L59).
