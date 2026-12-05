# `foleyard-discover` protocol and Node transport contract

Status: current (implementation contract for the native discovery sidecar).

The sidecar does **enumeration plus file metadata** only. Validation, database
reconciliation, metadata extraction, progress and error accounting stay in
Node, exactly as before. The Node walker is a permanent fallback.

## 1. Invocation

```
foleyard-discover --protocol 1 --root <ABSOLUTE_ROOT> --max-depth <N> \
  --extensions mp3,wav,ogg,flac,aiff,m4a,aac [--order walk|sorted]
```

- `--root` is the already-normalized `validation.normalizedPath`.
- `--extensions` is lowercase, comma separated, no dots, passed from Node's
  `SUPPORTED_AUDIO_EXTENSIONS`. Never hardcode the list in Rust.
- `--protocol`, `--root` and `--extensions` are required. `--max-depth`
  defaults to 128 and `--order` defaults to `walk`. `--flag=value` is also
  accepted; `--root` is read with `args_os`, so it does not have to be UTF-8.
  Unknown arguments, an unsupported protocol and malformed values exit `2`
  before the header is written.
- `--version`/`-V` prints `foleyard-discover <version> (protocol <n>, build
  <id>)` and exits `0`; `--help`/`-h` prints usage and exits `0`.
- `--order walk` (default) streams in walk order. `--order sorted` exists for
  tests only and sorts `R`/`S` by UTF-16 code units (`encode_utf16().cmp`).
  `E` diagnostics stay in walk order in both modes.
- stdin is a liveness channel: EOF means the parent is gone, exit now.
- stdout carries protocol lines only. stderr carries bounded diagnostics and
  is never parsed. The header line is flushed before the first record.

## 2. Output lines

UTF-8, LF, no BOM. The first line is one JSON header:

```json
{"kind":"header","protocol":1,"program":"foleyard-discover","version":"0.1.0","buildId":"<sha>","root":"C:\\Music","order":"walk","maxDepth":128}
```

Then zero or more prefix-tagged TSV records, then exactly one `Z` line:

```
R\t<rel>\t<size>\t<mtimeMs>
S\t<rel>\t<errno>
E\t<scope>\t<errno>\t<relpath>\t<message>
Z\t<status>\t<records>\t<statErrors>\t<walkErrors>\t<dirErrors>\t<truncated>
```

`rel` rules: root-relative, `/` separators, never absolute, no leading `/`, no
empty or `..` segment, no NUL. Escaped in one pass with `%` first:
`%`→`%25`, TAB→`%09`, LF→`%0A`, CR→`%0D`. Backslash is literal (and is
rejected by the Node side on Windows).

`size` is `u64` decimal. `mtimeMs` is a signed integer matching
`Math.trunc(stat.mtimeMs)` in Node; on Windows that value is the wrapped
positive value described in section 5.

`Z` fields:

| Field | Meaning |
| --- | --- |
| `status` | `ok` (no errors), `partial` (finished with errors), `failed` (root could not be read) |
| `records` | exact number of `R` lines |
| `statErrors` | exact number of `S` lines |
| `walkErrors` | exact number of walk problems (`dir`+`root`+`entry`), including ones not emitted because `E` is capped |
| `dirErrors` | exact number of `dir`+`root` problems (subset of `walkErrors`) |
| `truncated` | `1` when `E` lines were capped (100), else `0` |

`E` scope mapping: `dir`/`root` mean "root unhealthy"; `entry` is an error
count only. A synthesized error (the depth rejection) uses the `OTHER` code.
`S` means "file discovered, metadata unreadable": Node adds it to
`seenPaths`, calls `onDiscover`, increments the error count, and does not
upsert or touch it, so it is never marked removed.

Counts are exact even when `E` is capped; `truncated=1` means at least one
detail line was dropped. `Z` is therefore the authoritative error accounting:
Node must decide root health from `dirErrors`/`walkErrors`, not only from the
`E` lines it happened to receive.

Exit codes: `0` protocol completed (including `Z status=failed`), `2` usage or
unsupported arguments, `70` panic after the header. Any nonzero exit is a
transport failure. `EPIPE` on stdout exits quietly. The panic hook writes a
diagnostic to stderr and exits `70`; a fatal stdout error after the header also
uses `70`.

## 3. Walk semantics (must match the Node walker)

- `readdir`/`read_dir` failure in a child directory: emit `E scope=dir`, keep
  walking. Root failure: emit `E scope=root` and `Z status=failed`.
- Depth: a directory entry at depth `d` is descended when `d < maxDepth`;
  otherwise it is reported as `E scope=dir` (production's
  `Maximum scan depth exceeded`) and not descended.
- Symlinks, junctions and other reparse points are skipped: only
  `is_file()`/`is_dir()` from `DirEntry::file_type()` may be used. Never follow
  links.
- Extension matching follows `createExtensionMatcher`, not
  `Path::extension()`: take the substring after the **last** `.`, lowercase
  ASCII, match the supplied set. `.mp3` matches, `foo.` does not,
  `a.b.c.FLAC` matches `flac`.
- Names are emitted as-is (no case folding, no Unicode normalization).
  `to_string_lossy` is used for Windows UTF-16 names. A lone-surrogate
  filename probe on Windows returned `U+FFFD` from Node `readdir` as well, so
  the two runtimes agreed on the tested case; the wire format stays UTF-8 and a
  protocol v2 UTF-16/WTF-8 encoding is not needed for that observation.
- For a file, `entry.metadata()` failing emits `S`; `size`/`mtimeMs` come from
  the directory entry metadata, not a second `stat`.

## 4. Node adapter

`src/lib/scanner/native-discover.ts` implements `NativeDiscoverSource` from
`native-discover-contract.ts`:

```ts
stream(root, { batchSize, maxDepth, extensions, onWalkError, headerTimeoutMs })
  : AsyncGenerator<NativeDiscoverBatch, NativeDiscoverSummary>
```

It reconstructs paths as `path.join(root, ...rel.split("/"))` after rejecting
absolute/`..`/NUL segments, and asserts the result stays inside `root`. It
batches `R`/`S` records (default 500) and validates the `Z` counts. The generic
process transport lives in `src/lib/native/sidecar.ts`
(`SidecarProcess`, `resolveSidecarBinary`); discovery is one command on it and
a later peaks PR reuses the same process/lifecycle API.

## 5. mtime rule: Node is the oracle

Node/libuv on Windows stores the seconds part of the timestamp in a 32-bit
field, so the value wraps modulo 2^32. Node's `mtimeMs` is:

1. Convert FILETIME (100 ns ticks since 1601) to a signed delta from
   1970-01-01. This is exactly `filetime - 116444736000000000`.
2. `sec = floor(delta / 10_000_000)`, `frac100ns = delta - sec * 10_000_000`.
3. `secU32 = sec mod 2^32` (unsigned low 32 bits).
4. `mtimeMs = secU32 * 1000 + floor(frac100ns / 10_000)`.

Then Node applies `Math.trunc`, which is a no-op for this construction.

Observed on Windows (Node 22/24 oracle):

| File time (UTC) | `Math.trunc(stat.mtimeMs)` |
| --- | ---: |
| 1960-01-01T00:00:00Z | 3979348096000 |
| 1969-12-31T23:59:59.500Z | 4294967295500 |
| 1969-12-31T23:59:59.999Z | 4294967295999 |
| 1970-01-01T00:00:00Z | 0 |
| 2038-01-19T03:14:08Z | 2147483648000 |
| 2106-02-07T06:28:16Z | 0 |
| 2400-01-01T00:00:00Z | 684563712000 |

Rust reads the raw FILETIME with `std::os::windows::fs::MetadataExt::
last_write_time()` and applies the rule above. It must not ship the
prototype's signed pre-1970 value: Node is the fallback writer, and a
different value would make the DB alternate between two mtimes.

On non-Windows (not shipped; unit-tested only) Node is signed and truncates
toward zero, matching `Math.trunc(sec * 1000 + nsec / 1e6)`.

## 6. Shadow mode

`FOLEYARD_NATIVE_DISCOVER=shadow` runs the native walk and a Node oracle walk
for the same root, compares the canonical record hash and `S` set, logs one
aggregate line, and only applies the Node result. A native failure in shadow
never affects the scan. Shadow is for internal/dev verification, not users.
