# Migration: dotfiles repository to global mise workstation configuration

Status: **in progress; laptop cutover complete; desktop and work Mac pending**

This is the runbook for moving the public `dotfiles` repository's live
deployment from `~/.dotfiles` to a checkout at `~/.config/mise` on the personal
laptop, personal desktop, and work Mac. The private work configuration remains a
separate repository and becomes an additive overlay.

No migration commands that write or remove configuration should be run until the
new repository has been built, reviewed, and previewed from a separate checkout.

## Target state

### Public repository

- Repository name: `dotfiles`.
- Checkout on every machine: `~/.config/mise`.
- Installation/update mechanism: `mise bootstrap --adopt` followed by
  `mise bootstrap --update`.
- Shared configuration loads from `config.toml`.
- Platform configuration loads automatically through `auto_env = true`.
- A machine environment is explicit and saved in the untracked
  `miserc.local.toml`; it is not inferred from a hostname.
- Ordinary Git is the only cross-machine synchronization mechanism. Do not add
  `mise dot origin`, `sync`, or automatic tracked-file sharing as part of this
  migration.

Initial direct-migration public layout (preserve the existing top-level sources):

```text
~/.config/mise/                 # public dotfiles Git checkout
├── config.toml                 # common tools, packages, and dotfile entries
├── config.linux.toml           # Linux-only tools/settings
├── config.fedora.toml          # Fedora packages/repositories
├── config.desktop.toml         # only actual desktop differences
├── config.laptop.toml          # add only when an actual laptop delta exists
├── miserc.toml                 # auto_env = true
├── bin/
├── fish/
├── git/
├── nvim/
├── pi/                         # public client configuration only
├── ...                         # other reviewed top-level sources
├── tasks/                      # only globally available tasks, if needed
├── .mise/                      # optional repository-development tools/tasks
├── .gitignore
└── README.md
```

Do not add a `files/` container during the direct migration. A payload container or
target-relative `dotfile_groups` trees can be evaluated later as a separate refactor.

Use `config.desktop.toml` for resources such as ROCm, a model server, and
inbound SSH only when they should exist exclusively on the desktop. Keep model
*client* configuration shared if the laptop connects to the desktop's server.
Do not create capability modules, environment sets, or per-application public
`conf.d` folders during the initial migration.

### Private work overlay

- Keep the existing private work repository and its credentials/private data
  separate from the public repository.
- Expose that checkout to global mise through one ignored link:

  ```text
  ~/.config/mise/conf.d/work -> ~/src/workstation-work
  ```

- The private checkout contains `mise.toml`, optional `mise.macos.toml`, and its
  source files. Its presence activates the overlay; no public work environment
  or private repository URL is required.
- The public bootstrap must succeed without access to the private repository.
- Private configuration must not be copied into the public source tree or committed
  to the public repository.

### Deliberate simplifications

- Remove dotfile entries that deploy mise's own `config.toml`,
  `config.linux.toml`, `config.fedora.toml`, and `miserc.toml`. Adoption makes
  those files native global configuration rather than deployed symlinks.
- Use relative top-level sources such as `git/config`; do not carry forward the
  absolute `~/.dotfiles/...` source convention.
- Manage Bash mise activation natively with `bootstrap.mise_shell_activate` and
  `bashrc = "shims"`; omit the old `bashrc.d` mise script and unused ROCm script.
- Keep identity configuration minimal: use explicit item IDs, omit the re-imaged
  lab/Workstation keys and inbound `authorized_keys` management, and pin
  `forge-auth.pub` for Tangled, GitHub, and GitLab.
- Omit the rarely used `nono` tool and profile from the initial base; re-evaluate
  Pi sandboxing separately later.
- Omit the `bin/` helper scripts and their `~/.local/bin/` deployment entry from
  the initial base; the old checkout remains available for reference.
- Omit the shared global `AGENTS.md`; Pi's default system prompt already directs
  agents to the bundled documentation and to read it before harness changes.
- Keep `gcc` in the Fedora packages for now; `nvim-treesitter` still compiles
  parsers with a C compiler. Do not create `config.desktop.toml` until an actual
  desktop-only difference is identified.
- Enforce the committed lockfiles: global tools use `locked = true` with
  `locked_scopes = ["global"]`, and repository-development tools set
  `tool_config.locked = true` in `.mise/config.toml`.
- Preserve OAuth and the existing public `op read` references in
  `pi/auth.linux.json` for API-key providers. Never copy live `auth.json` or
  resolved credentials. Use native merge permissions to create `auth.json` as
  `0600` and a bootstrap directory to create its parent as `0700`; retain
  permissions-only hardening for existing files. No pre-dotfiles seed hook is
  needed. Existing live merged keys are left untouched during unapply.
- Keep symlink/symlink-each, merge, permissions, and marker-block behavior unless
  there is a specific reason to change it.
- Do not make `configure-forge-remotes` an unconditional final bootstrap hook.
  Preserve it as an explicitly run development task or document manual remote
  setup. Bootstrap must also work from outside the repository directory.
- Keep `.pi/` repository-local if its skills should only load while developing
  the dotfiles repository.
- Preserve the existing top-level source layout and explicit entries for the direct
  migration. Defer `dotfile_groups` and new tracking experiments until the initial
  migration has stabilized.
- Do not start automatic dotfile history watching or cross-machine tracked-file
  synchronization during the initial migration. The optional post-migration sequence
  below starts local-only and requires separate approval for watching or sharing.

## Current-state facts and preservation requirements

As observed on the current laptop:

- `~/.dotfiles` is a clean `main` checkout and is the source of the active public
  configuration.
- `~/.config/mise` is an ordinary directory, not a Git checkout.
- These entries are symlinks into `~/.dotfiles`:
  - `config.toml`
  - `config.linux.toml`
  - `config.fedora.toml`
  - `miserc.toml`
- `~/.config/mise/config.local.toml` is a real, machine-local file. It documents
  the dotfile history experiment and currently tracks `~/.bashrc`. Preserve it;
  do not accidentally replace it with a symlink or commit its machine-local
  contents without an explicit decision.
- The existing `~/.bashrc` tracking history belongs to mise's local state, not
  the public dotfile source repository. Dotfile unapply does not remove tracked
  history.
- Pi's live `auth.json` is application-writable and receives merged keys. Do not
  print, commit, copy into the public source tree, or casually delete it.
- `mise dot unapply` leaves merged keys and permissions-only entries alone. This
  is expected; do not use `--force` merely to make the plan look cleaner.
- Package removal is not part of the cutover. Existing installed packages and
  tools can remain installed.

## Safety rules

1. Finish and review the new repository before unapplying the old one.
2. Preview every destructive operation. Review conflicts rather than adding
   `--force` or `--yes` reflexively.
3. Keep the old `~/.dotfiles` checkout and the pre-migration backup until all
   three machine compositions have been verified.
4. Do not move or delete the old repository while live configuration still
   symlinks to it.
5. Do not run the old and new dotfile apply operations concurrently or let them
   manage the same target while both configurations are active.
6. Never put private work files, resolved credentials, or Pi runtime credentials
   in public Git history.
7. Migrate the laptop first, then the desktop, then reconnect the work overlay.
8. Treat package/tool upgrades as a separate operation. Do not use `--upgrade`
   for the initial migration.

## Phase 1: prepare the migrated configuration without changing live state

- [x] Choose and record the public repository URL as
      `PUBLIC_DOTFILES_URL=https://tangled.org/spencergilbert.dev/dotfiles`.
- [x] Stage the migration in a separate checkout at
      `~/src/tangled.org/spencergilbert.dev/workstation`. Do not create it at
      `~/.config/mise` yet.
- [x] Revise the initial `config.toml` draft from `files/...` sources to the direct
      top-level layout before copying any application sources.
- [x] Add `config.toml`, `miserc.toml`, and the required platform files.
- [x] Set `auto_env = true` in `miserc.toml`, not in `config.toml`.
- [x] Preserve an appropriate `min_version` for the mise features in use.
- [x] Replace the Pi auth-seeding hook with native merge/directory permissions
      after an isolated dummy merge created `auth.json` as `0600` and its parent
      as `0700` on the first full bootstrap. OAuth flows remain untested.
- [x] Move/copy reviewed public application sources into their existing top-level
      directories, rather than blindly copying generated state or runtime credentials.
- [x] Convert dotfile sources to relative top-level paths such as `git/config` and
      remove entries that self-deploy mise configuration.
- [x] Put common configuration in `config.toml`. Move only demonstrated host
      differences into `config.desktop.toml`; defer `config.laptop.toml` if the
      laptop currently needs nothing unique.
- [x] Keep repository-development tools in `.mise/config.toml` unless they are
      intended to be installed globally on every machine.
- [x] Confirm no task is needed by global bootstrap; document manual remote setup
      instead of running the old forge task. Bootstrap must work outside the checkout.
- [x] Generate and commit relevant mise lockfiles so tool resolution is
      reviewable and consistent between hosts.
- [x] Add at least these public `.gitignore` entries:

      ```gitignore
      /config.local.toml
      /config.*.local.toml
      /miserc.local.toml
      /conf.d/work/
      ```

- [x] Replace `install.sh` documentation with the native adoption/update flow.
      Keep the old repository's installer untouched for rollback.
- [x] Copy this runbook into the development checkout as `docs/migration.md` or
      keep another copy outside `~/.config/mise`; the live directory must move
      aside before adoption.
- [x] Review the complete public diff for private paths, hostnames, identities,
      tokens, resolved `op read` results, and other credentials.
- [x] Land the reviewed migrated tree on the existing public `dotfiles`
      repository, preserving the old `main` commit for rollback. Keep the old
      checkout and mirrors available and unchanged during cutover.

## Phase 2: preview in isolation

Run previews from `$HOME`, not from inside the old or new project, so the test
exercises global configuration discovery. Temporarily point `MISE_CONFIG_DIR`
at the development checkout:

```bash
cd "$HOME"
export MISE_CONFIG_DIR="$HOME/src/tangled.org/spencergilbert.dev/workstation"
```

Verify loaded files before looking at changes:

```bash
mise config ls
mise -E desktop config ls
mise bootstrap status
mise bootstrap --dry-run
mise -E desktop bootstrap --dry-run
mise dot diff
mise -E desktop dot diff
```

Check that:

- [x] Base previews do not load `config.desktop.toml`.
- [x] With no `config.desktop.toml` yet, desktop previews are identical to base;
      add and verify one only when an actual desktop delta exists.
- [x] Linux/Fedora files load automatically on Fedora.
- [x] No active source refers to `~/.dotfiles`.
- [x] No entry self-deploys global mise configuration.
- [x] Shared and host-specific ownership of each target is unambiguous.
- [x] Hooks and global tasks work from `$HOME`.
- [x] The base configuration has no dependency on the private work repository.
- [x] The plan contains no unexplained deletion or replacement of application-
      writable files.

Preview recorded from `$HOME` with `MISE_CONFIG_DIR` pointing at the development
checkout: only the intended symlink repoints and the expected Pi `merge:shared`
difference appear; no old-checkout source is active.

Unset the override before returning to the live configuration:

```bash
unset MISE_CONFIG_DIR
```

A fresh-machine preview cannot prove everything about an already populated home
directory. Review the existing-machine unapply/apply steps below separately.

## Phase 3: cut over the personal laptop

Perform these steps in one attended shell session. Do not start with `--force`.

### Capture and preserve

- [ ] Confirm old repository changes are either committed or intentionally
      preserved outside the migration:

      ```bash
      git -C ~/.dotfiles status --short --branch
      ```

- [ ] Capture current state for comparison:

      ```bash
      mise bootstrap status
      mise dot status
      ```

- [ ] Preserve a copy of this runbook outside the live config directory if it is
      not already in the new development checkout.
- [ ] Ensure `~/.config/mise/config.local.toml` and the Pi live state remain in
      place until the directory-wide backup step. Do not print credential files.
- [x] Do not restore `~/.bashrc` tracking into the new checkout; the new base
      writes its native activation block into `~/.bashrc`, and the old
      `config.local.toml` stays only in the backup.

### Unapply the old deployment while it is still intact

```bash
mise dot unapply --dry-run
```

- [x] Previewed and removed the obsolete Workstation key from live
      `~/.ssh/authorized_keys`. Backup preserved at
      `~/.ssh/authorized_keys.mise-backup-20261230T211526.418`; the live file
      remains `0600` with zero keys until a replacement is intentionally added.
- [x] Review every target. Investigate modified copies, changed blocks, or other
      conflicts individually.
- [x] Confirm the plan removes old symlinks/blocks but does not claim to erase
      merged Pi keys or tracked-file history.

Dry-run preview confirmed removal of the old `~/.bashrc.d/`, `~/.local/bin/`,
`~/.config/nono/`, and `~/.config/pi/AGENTS.md` entries plus the old managed
blocks, while leaving `~/.config/mise/config.local.toml` and merged Pi keys in
place.

Then, if the preview is understood:

```bash
mise dot unapply
```

Do not delete `~/.dotfiles`; it is required for rollback.

### Move the old global config aside and adopt the new repository

Choose and record a backup path:

```bash
backup="$HOME/.config/mise.pre-workstation-$(date +%Y%m%d-%H%M%S)"
mv "$HOME/.config/mise" "$backup"
printf 'Preserved old global config at %s\n' "$backup"
```

The backup includes `config.local.toml` and the original copy of this runbook.
Adoption requires the destination to be missing, empty, or already a suitable
checkout; moving the entire directory satisfies that requirement.

For a laptop with no host-specific file:

```bash
mise bootstrap --adopt "$PUBLIC_DOTFILES_URL" --yes
```

If `config.laptop.toml` was created because it has real deltas:

```bash
mise -E laptop bootstrap --adopt "$PUBLIC_DOTFILES_URL" --save-env --yes
```

Do not restore `config.local.toml` or its `~/.bashrc` track declaration into the
new checkout. The backup retains the old file and tracking history for rollback
and reference, while the new base owns `~/.bashrc` through its native activation
block. If clearing the old tracking state is desired before the old deployment
ends, explicitly run `mise dot untrack ~/.bashrc` (history is retained).

### Verify the laptop

```bash
mise config ls
mise bootstrap status
mise bootstrap --dry-run
mise dot status
mise dot diff
```

- [ ] Only the intended base/platform/host configuration is active.
- [ ] `git status` in `~/.config/mise` is clean except for ignored local files.
- [ ] `miserc.local.toml`, when present, selects only the intended host profile.
- [ ] No live managed symlink points into `~/.dotfiles`.
- [ ] Shell startup, Git/signing, SSH client configuration, editor, terminal, and
      Pi start normally.
- [ ] `ssh -G` produces the intended effective client configuration.
- [ ] Pi settings/model client configuration are correct and `auth.json` remains
      private with mode `0600`; do not display its contents.
- [ ] 1Password-backed references work after the normal interactive sign-in;
      absence of an unlocked vault is not a reason to put secrets in Git.
- [ ] A second `mise bootstrap` is idempotent apart from explicitly designed
      informational/hook output.
- [ ] Daily edit/commit/push and `mise bootstrap --update` workflows work.

## Phase 4: cut over the personal desktop

Do not assume the desktop's current state matches the laptop.

- [ ] Record its existing repository, global config, local config, overlays, and
      uncommitted changes.
- [ ] Preserve any desktop-local files and application-writable state.
- [ ] If it runs the old deployment, preview and run its old `mise dot unapply`
      before moving its old global config aside.
- [ ] Resolve existing `~/.config/mise` contents so adoption has a missing,
      empty, or compatible destination. Never delete an unreviewed checkout.
- [ ] Install mise first if necessary, then adopt the base configuration. No
      `config.desktop.toml` exists yet, so do not save a desktop environment
      solely for the sake of having one:

      ```bash
      mise bootstrap --adopt "$PUBLIC_DOTFILES_URL" --yes
      ```

      If a real `config.desktop.toml` is identified and added first, use
      `mise -E desktop bootstrap --adopt "$PUBLIC_DOTFILES_URL" --save-env --yes`.

- [ ] Verify `config.desktop.toml` loads if present; otherwise verify the base
      configuration is the intended desktop configuration. Verify laptop-only
      resources are not present.
- [ ] Verify desktop-only services/GPU/model-server behavior explicitly.
- [ ] Verify shared Pi client configuration can reach the intended model server.
- [ ] Run the same status, diff, application, permissions, and idempotency checks
      used on the laptop.
- [ ] Confirm a normal `mise bootstrap --update` pulls and applies a harmless test
      change after the initial cutover.

## Phase 5: reconnect the private work overlay on macOS

- [ ] Identify the actual existing private work checkout and preserve all local
      changes. `~/src/workstation-work` is the suggested destination, not a
      requirement to discard its current path.
- [ ] Ensure the public base bootstraps on macOS without Linux/Fedora-only paths,
      programs, packages, or credential references becoming active.
- [ ] Confirm the work Mac architecture matches the committed lockfile platforms
      (`linux-x64`, `macos-arm64`); regenerate lockfiles if it is Intel.
- [ ] Restructure the private checkout as a `conf.d` folder: `mise.toml`,
      `mise.macos.toml` as needed, and private source files alongside them.
- [ ] Create the ignored link only on the work machine:

      ```bash
      mkdir -p ~/.config/mise/conf.d
      ln -s ~/src/workstation-work ~/.config/mise/conf.d/work
      ```

      Adjust the source if the existing private checkout stays elsewhere. Check
      first that the target link does not already exist.
- [ ] Confirm the public repository remains clean and `/conf.d/work/` is ignored.
- [ ] Confirm with `mise config ls` that the private `mise.toml` and macOS
      variant load through the overlay.
- [ ] Preview `mise bootstrap --dry-run` and `mise dot diff`; resolve duplicate
      target ownership rather than relying on accidental precedence.
- [ ] Apply and verify work Git identity/signing, macOS settings, private Pi/MCP
      configuration, and secret-provider access.
- [ ] Verify the public repository can still be cloned and bootstrapped on a
      machine with no access to the private work URL.

## Post-migration refactor sequence

These phases are optional and are not requirements for initial migration completion.
Finish and stabilize the direct migration on all three machines first. Each phase
needs separate review, previews, and rollback; do not combine it with the initial
cutover or a package/tool upgrade pass.

### 1. Local-only tracking experiment

- [ ] Preserve the backup copy of `config.local.toml` and `~/.bashrc` local
      history; do not restore the old `~/.bashrc` track declaration because the
      base manages that file with a native activation block.
- [ ] Start with a disposable file and an isolated `MISE_CONFIG_DIR` to learn how
      tracking, checkpoints, and rollback behave.
- [ ] Then select one noncritical, application-writable file that is not owned by the
      deployment. Do not track credentials or runtime secret stores.
- [ ] Keep the experiment local-only: do not enable automatic history watching,
      `mise dot origin`, `sync`, or automatic tracked-file sharing.
- [ ] Evaluate direct editing, application-written changes, checkpoint review, and
      rollback. Document whether tracking is useful before expanding it.

### 2. `dotfile_groups` refactor

- [ ] Limit the refactor to files that remain deploy-from-repository after the
      tracking experiment; do not refactor files better suited to tracking.
- [ ] Design target-relative group trees, optionally beneath a payload container,
      rather than treating `files/` as a mise standard.
- [ ] Preview loaded configuration and `mise dot diff` from `$HOME` for the base,
      platform, and explicit host environments.
- [ ] Write an explicit unapply/apply ownership plan before moving sources or removing
      declarations. Retain the old declarations until mise has removed their ownership.
- [ ] Verify symlink/symlink-each, merge, permissions, marker-block, and idempotency
      behavior on each machine.
- [ ] Keep the private work overlay separate and resolve any duplicate target ownership.

### 3. Optional watching and synchronization decisions

- [ ] Consider automatic history watching only after the local-only experiment has
      demonstrated value and its runtime behavior has been reviewed.
- [ ] Consider `mise dot origin` and tracked-file synchronization as a separate explicit
      decision. Ordinary Git remains the only synchronization mechanism unless that
      requirement is deliberately changed.
- [ ] Revisit public/private repository requirements and credential exclusions before
      sharing any tracked history.

## Rollback on either personal machine

Rollback restores the old deployment; it does not require deleting packages or
rewriting credential stores.

1. Stop and preserve diagnostics. Do not repeatedly apply both configurations.
2. Preview removal of the new deployment:

   ```bash
   mise dot unapply --dry-run
   ```

3. Review and run `mise dot unapply` if the targets are correct. Leave tracked
   history and application-writable merged state alone.
4. Move the new `~/.config/mise` checkout aside rather than deleting it.
5. Move the recorded `~/.config/mise.pre-workstation-*` backup back to
   `~/.config/mise`, including its real `config.local.toml` and old symlinks.
6. Ensure the old `~/.dotfiles` checkout is still present and trusted, then run
   the old configuration without updating it first:

   ```bash
   mise trust ~/.dotfiles
   mise -C ~/.dotfiles bootstrap --yes
   ```

7. Verify old symlinks, shell/Git/SSH behavior, and Pi permissions. Only after
   recovery is complete should the failed new checkout be changed or removed.

If the old dotfile sources or declarations have been deleted before unapply,
stop: rollback can no longer rely on mise identifying everything it owns. This
is why the old checkout is retained.

## Routine operation after migration

- Edit public sources in their reviewed top-level directories within
  `~/.config/mise`, or edit a symlinked live file and let the edit land in that checkout.
- Use `mise dot diff`, `mise bootstrap --dry-run`, and Git review before applying
  or publishing changes.
- Use ordinary Git pull/push for source changes and `mise bootstrap --update` on
  the other machine to converge.
- Use `mise bootstrap --update --upgrade` only for an intentional upgrade pass.
- Keep `config.local.toml`, `config.*.local.toml`, and `miserc.local.toml`
  machine-local.
- Do not run the old `~/.dotfiles/install.sh` after cutover.

## Completion and cleanup

The optional post-migration refactor sequence is not part of initial migration
completion.

- [ ] Laptop, desktop, and work Mac have all passed their verification checks.
- [ ] Both fresh/adopt and existing-machine/update paths are documented in the
      new public README.
- [ ] Private work setup documents creation of its one overlay link.
- [ ] No managed live files point into the old `~/.dotfiles` checkout.
- [ ] Public and private Git histories contain no resolved credentials.
- [ ] Old backups and local mise history remain available for a stabilization
      period.
- [ ] Archive or mark the old public repository as superseded.
- [ ] Only after the stabilization period, remove obsolete checkouts/backups that
      are no longer needed. Package and local-history cleanup remain separate,
      explicitly reviewed operations.
