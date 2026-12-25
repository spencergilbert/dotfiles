# Dotfiles project instructions

## Working with `mise dot`

The `[dotfiles]` declarations in `mise.toml`, `mise.linux.toml`, and
`mise.fedora.toml` deploy files from this checkout to their live locations. When
changing managed configuration:

1. **Edit the repo source, not the deployed target.** Sources live under
   `~/.dotfiles`; targets live under paths such as `~/.config`. Default entries
   are symlinks, but templates, copies, merges, blocks, and permissions need to
   be reapplied after their source or declaration changes.
2. **Preview, then apply.** Use `mise dot status` to find entries needing
   attention, `mise dot diff` to preview changes, and `mise dot apply` to deploy
   them. All three accept an optional target path. Apply runs bootstrap hooks
   and writes live files, so do not use it merely to inspect state. Review
   conflicts rather than hiding them with `--force` or `--yes`.
3. **Use absolute sources.** Always declare sources as `~/.dotfiles/...`.
   Relative sources break when `mise.toml` is loaded through the
   `~/.config/mise/config.toml` symlink from another working directory.
4. **Preserve the entry's mode.** `symlink` and `symlink-each` link repo files
   into place; `template` renders a source; `merge = true` merges source keys
   into an existing live file; `block` manages a marker-delimited region;
   `permissions` changes only file permissions. In particular, do not replace a
   merged live file with its source or convert a managed block into an
   unmarked line edit.
5. **Treat `unapply` as removal, not undo.** It removes targets or managed
   blocks that `apply` deployed. Preview with `mise dot unapply --dry-run`, and
   run it before deleting a declaration while mise can still identify what it
   owns. Sources and declarations are otherwise kept.

Prefer editing declarations directly. If `mise dot add` is useful for bootstrapping
an entry, preview it with `--dry-run` and review both the config and source changes;
do not use it blindly on merged files. `mise dot apply` deploys local state and
never pulls from other machines—`sync` and `pull` belong to mise's separate
tracked-file history workflow, not ordinary Git updates.
