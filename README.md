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

🟩 leyyo
🟩 monorepo

🟦 typescript

🟥 x-monorepo

# @leyyo/test-mono

The test kit of the Leyyo platform:

| Package            | Folder            | What                                                                         |
| ------------------ | ----------------- | ---------------------------------------------------------------------------- |
| `@leyyo/test`      | `workspaces/base` | test applications, overrides, calls without a server, resets, Vitest         |
| `@leyyo/test-velo` | `workspaces/velo` | Velo, the made-up bicycle shop of the samples: its data, logos and factories |

What belongs to one area (a memory SQL database, a remote client on the in-memory server) lives
in that area's own repository, under its `/testing` export; this repository holds only what every
application needs. The design and its decisions are in `docs/design.md`, the next steps in
`docs/todo.md` of leyyo/common-mono.

```bash
npm ci
npm run check
```
