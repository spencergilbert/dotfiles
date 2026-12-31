# dotfiles

Personal workstation configuration for mise, kept as an auth-free public base.
Machine- and OS-specific configuration is layered on top; private work
configuration remains in a separate overlay repository.

## Install and update

Install the base configuration on a personal machine:

```sh
mise bootstrap --adopt https://tangled.org/spencergilbert.dev/dotfiles
```

Later, pull reviewed changes and converge the machine with:

```sh
mise bootstrap --update
```

Use `--upgrade` only for an intentional package/tool upgrade pass. Bootstrap
does not change Git remotes; review and configure `origin` and any push mirrors
manually.

Tool versions are locked in the committed `mise*.lock` files, and locked mode is
enabled for the global configuration. After changing a tool request, run
`mise lock --global` from the checkout and review the lockfile change. Repository
development tools use `.mise/mise.lock`; refresh it with `mise lock` from inside
the repository.

For a machine with a real host-specific environment, select it explicitly and
save that choice in the ignored `miserc.local.toml`:

```sh
mise -E desktop bootstrap --adopt https://tangled.org/spencergilbert.dev/dotfiles --save-env
```

Do not create a host environment until an actual difference exists.

## Layout

| Path | Contents |
| --- | --- |
| `config.toml` | Shared tools, bootstrap settings, and dotfile entries |
| `config.linux.toml` | Linux tools, SSH agent configuration, and Linux settings |
| `config.fedora.toml` | Fedora DNF packages, COPR, and the 1Password RPM repo |
| `config.desktop.toml` | Optional desktop-only differences |
| `miserc.toml` | Automatic platform configuration with `auto_env = true` |
| `fish/` | Fish shell startup |
| `git/`, `ghostty/`, `bat/`, `nvim/` | Application configuration |
| `pi/` | Reviewed public Pi client configuration; no runtime credentials |
| `.mise/` | Repository-development tools, not global machine tools |
| `docs/migration.md` | Living migration and rollback guide |

Application sources remain in their existing top-level directories. Dotfile
sources are relative to the declaring config file, and `dotfiles.root` follows
`mise_config_dir` so development previews and adopted checkouts are portable.

Bash mise activation is managed natively with `bootstrap.mise_shell_activate`
(`bashrc = "shims"`). Fish activation remains in `fish/conf.d/20-mise.fish`.
The SSH agent uses explicit item IDs only; `forge-auth.pub` is pinned for
Tangled, GitHub, and GitLab.

## Daily workflow

Edit repository sources or symlinked live files, then review before applying or
publishing:

```sh
mise dot status
mise dot diff
mise bootstrap --dry-run
git status
```

Use ordinary Git pull/push for source changes and `mise bootstrap --update` on
other machines. Review and commit lockfile updates with tool-request changes.
Do not use `mise dot origin`, tracked-file synchronization, or automatic history
watching in this workflow.

Removing a DNF package entry does not uninstall that package. Review package
removal separately rather than running a broad prune during migration.

## Pi credentials

Pi supports OAuth and the existing public `op read` references in
`pi/auth.linux.json`. API keys are resolved locally by `op`; raw keys and live
runtime credentials are never stored in Git. Pi owns runtime `auth.json`, while
mise merges only those references.

Native merge permissions create `auth.json` as `0600`, bootstrap creates its
parent as `0700`, and a permissions-only entry hardens existing files on later
applies. No pre-dotfiles seed hook is needed. Never print, commit, or copy live
`auth.json` or resolved credentials into this repository.

## Private work overlay

The public base bootstraps without access to the private work repository. On
the work Mac only, expose the existing private checkout through one ignored
link, adjusting the source path if necessary:

```sh
mkdir -p ~/.config/mise/conf.d
ln -s ~/src/workstation-work ~/.config/mise/conf.d/work
```

Review the overlay's config and preview duplicate target ownership before
applying it.

## License

MIT-0
