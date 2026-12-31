# Workstation project instructions

## Working with `mise dot`

The declarations in `config.toml`, `config.linux.toml`, and
`config.fedora.toml` deploy sources from this checkout to their live locations.
When changing managed configuration:

1. **Edit the repo source, not the deployed target.** Default entries are
   symlinks, but copies, templates, merges, blocks, and permissions may need to
   be reapplied after their source or declaration changes.
2. **Preview, then apply.** Use `mise dot status` and `mise dot diff` to inspect
   state. `mise dot apply` writes live files; review conflicts rather than
   hiding them with `--force` or `--yes`.
3. **Use relative top-level sources.** Sources such as `git/config` resolve from
   the declaring config file. `dotfiles.root` is `{{ mise_config_dir }}` so the
   checkout remains portable and isolated previews do not use the live config.
4. **Preserve the entry's mode.** Do not replace merged live files with their
   sources, convert managed blocks into unmarked edits, or change symlink,
   copy, template, merge, block, or permissions behavior without a reason.
5. **Treat `unapply` as removal, not undo.** Preview with
   `mise dot unapply --dry-run` and run it before deleting a declaration while
   mise can still identify what it owns.

Use ordinary Git for source synchronization. Do not add `mise dot origin`,
`sync`, automatic tracked-file sharing, or history watching to this repository's
workflow.

Pi owns its runtime `auth.json`. Never print, commit, or copy live credentials or
resolved secrets. Preserve OAuth and the existing public `op read` references in
`pi/auth.linux.json`; raw API keys stay out of Git. Native merge permissions
create `auth.json` as `0600`, bootstrap creates its parent as `0700`, and
permissions-only hardening remains for existing files. No seed hook is needed.
