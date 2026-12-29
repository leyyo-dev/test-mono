<!-- prettier-ignore-start -->
<!-- banner:start -->
```text
   ░██                        ░██
   ░██                        ░██
░████████░███████  ░███████░████████
   ░██  ░██    ░██░██         ░██
   ░██  ░█████████ ░███████   ░██
   ░██  ░██              ░██  ░██
    ░████░███████  ░███████    ░████

░█████████████  ░███████ ░████████  ░███████
░██   ░██   ░██░██    ░██░██    ░██░██    ░██
░██   ░██   ░██░██    ░██░██    ░██░██    ░██
░██   ░██   ░██░██    ░██░██    ░██░██    ░██
░██   ░██   ░██ ░███████ ░██    ░██ ░███████
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

_Testing tools for Leyyo applications and providers._

🟩 leyyo
🟩 monorepo

🟦 typescript

🟥 x-monorepo

# @leyyo/test-mono

The test kit of the Leyyo platform:

| Workspace                                                                | Package                                                              | What                                                                         |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [base](https://github.com/leyyo-dev/test-mono/tree/main/workspaces/base) | [`@leyyo/test`](https://www.npmjs.com/package/@leyyo/test)           | test applications, overrides, calls without a server, resets, Vitest         |
| [velo](https://github.com/leyyo-dev/test-mono/tree/main/workspaces/velo) | [`@leyyo/test-velo`](https://www.npmjs.com/package/@leyyo/test-velo) | Velo, the made-up bicycle shop of the samples: its data, logos and factories |

What belongs to one area (a memory SQL database, a remote client on the in-memory server) lives
in that area's own repository, under its `/testing` export; this repository holds only what every
application needs. The design and its decisions are in `docs/design.md`, the next steps in
`docs/todo.md` of leyyo/common-mono.

```bash
npm ci
npm run check
```
