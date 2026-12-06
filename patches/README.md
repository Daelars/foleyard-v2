# Local dependency patches

Bun applies the patches listed under `patchedDependencies` in `package.json`
on install; the patch files live here and are committed.

## `music-metadata@11.12.3.patch`

Reuse a single `CombinedTagMapper` per process instead of rebuilding it for
every parsed file.

### Why

`MetadataCollector` runs `new CombinedTagMapper()` in its constructor, and a
collector is created for every `parseFile` / `parseBuffer` call. The
constructor registers eleven per-format mappers, which builds their tag tables
and upper-cases several hundred keys (the `CaseInsensitiveTagMap` subclasses
copy + upper-case their whole table in the constructor). Measured on this
checkout (Windows 11, Node 24, 32 KiB in-memory `parseBuffer`,
`{ duration: false, skipCovers: true }`):

| measurement | before | after | delta |
| --- | ---: | ---: | ---: |
| `new CombinedTagMapper()` | 0.237–0.249 ms | n/a (lookup 0.00002 ms) | −0.237 ms |
| `parseBuffer` 32 KiB mp3, CPU | 0.354–0.359 ms | 0.188–0.198 ms | −0.161 ms |
| `parseBuffer` 32 KiB wav, CPU | 0.250–0.255 ms | 0.089–0.114 ms | −0.153 ms |
| `parseBuffer` 32 KiB mp3, wall | 0.485–0.510 ms | 0.248–0.288 ms | −0.232 ms |
| `parseBuffer` 32 KiB wav, wall | 0.424–0.429 ms | 0.163–0.196 ms | −0.250 ms |

Best of five runs of 3,000 parses, alternating before/after processes. The
wall-clock delta is larger than the CPU delta because dropping the per-parse
allocation also removes GC work. The library's own scan profile attributed
0.168 ms per parse to this constructor (17.8% of scan CPU), matching the CPU
deltas above.

The individual mappers are stateless: `tagTypes` and `tagMap` are set once in
the constructor and never written afterwards; `mapGenericTag` clones the tag
before `postMap`, and the only `postMap` overrides (`ID3v24TagMapper`,
`VorbisTagMapper`) mutate that clone plus their `warnings` argument (the
per-parse `MetadataCollector`). Nothing is cached between tags, so sharing one
mapper across parsers and across concurrent parses is safe.

### Parity

`mm.parseFile(p, { duration: false, skipCovers: true })` on a seeded sample of
500 mp3 + 500 wav + all 11 m4a + 1 flac files in the measurement library
(1,012 files). Full `format` object and `common` tags serialized with sorted
keys: 1,012 / 1,012 identical, 0 errors, both runs.

### Upstream status

- Installed: `music-metadata` 11.12.3. Latest on npm: 12.3.4 (checked
  2026-11-03).
- Not fixed upstream. `lib/common/MetadataCollector.ts` on `main` still has
  `private tagMapper = new CombinedTagMapper();`, and
  `CombinedTagMapper.ts` still builds all mappers in its constructor.
- `main` also removed the duplicate `new MP4TagMapper()` registration
  (#2809) and added a CAF mapper, so the patch below is v11-specific; the
  upstream change is the two hunks in `CombinedTagMapper` +
  `MetadataCollector` only.

### Upstream issue + PR description (not filed — maintainer's call)

**Title:** Reuse one `CombinedTagMapper` instead of rebuilding it for every parse

**Body:**

> ### Motivation
>
> `MetadataCollector` constructs a `CombinedTagMapper` in its constructor, and
> one collector is created per `parseFile` / `parseBuffer` call. That
> constructor instantiates eleven tag mappers and, for the
> `CaseInsensitiveTagMap` subclasses, copies and upper-cases the whole tag
> table. On a 32 KiB in-memory parse of an mp3 this costs 0.24 ms out of a
> 0.51 ms parse (47%), and 0.16 ms of measured CPU per parse. In a
> 15,877-file library scan it was 17.8% of total scan CPU.
>
> All mappers are stateless: their `tagTypes` / `tagMap` fields are only read
> after construction, `mapGenericTag()` clones the tag before `postMap()`, and
> the `postMap()` overrides only mutate that clone and the per-parse
> `warnings` collector. One shared instance is therefore safe, including across
> concurrent parses.
>
> ### Change
>
> Add a lazily created module-level singleton and use it from
> `MetadataCollector`. `CombinedTagMapper` itself stays public and
> constructible, so callers that want their own table can still create one.
>
> ### Result
>
> 1,012-file parity run (500 mp3, 500 wav, all m4a/flac, seeded sample):
> identical `format` and `common` output. `parseBuffer` 32 KiB CPU per parse:
> mp3 0.354 → 0.188 ms, wav 0.250 → 0.089 ms. Singleton lookup costs
> 0.00002 ms.
>
> ### Diff

```diff
--- a/lib/common/CombinedTagMapper.js
+++ b/lib/common/CombinedTagMapper.js
@@ -9,6 +9,16 @@ import { RiffInfoTagMapper } from '../riff/RiffInfoTagMap.js';
 import { MatroskaTagMapper } from '../matroska/MatroskaTagMapper.js';
 import { AiffTagMapper } from '../aiff/AiffTagMap.js';
 import { InternalParserError } from '../ParseError.js';
+let combinedTagMapper;
+/**
+ * Return the shared combined tag mapper. The individual tag mappers are
+ * stateless (they only read their immutable tag tables), so a single instance
+ * can serve every parser instead of being rebuilt for each parsed file.
+ * @returns {CombinedTagMapper} shared tag mapper
+ */
+export function getCombinedTagMapper() {
+    return combinedTagMapper ?? (combinedTagMapper = new CombinedTagMapper());
+}
 export class CombinedTagMapper {
     constructor() {
         this.tagMappers = {};
--- a/lib/common/MetadataCollector.js
+++ b/lib/common/MetadataCollector.js
@@ -1,7 +1,7 @@
 import { TrackTypeValueToKeyMap, } from '../type.js';
 import initDebug from 'debug';
 import { isSingleton, isUnique } from './GenericTagTypes.js';
-import { CombinedTagMapper } from './CombinedTagMapper.js';
+import { getCombinedTagMapper } from './CombinedTagMapper.js';
 import { CommonTagMapper } from './GenericTagMapper.js';
 import { toRatio } from './Util.js';
 import { fileTypeFromBuffer } from 'file-type';
@@ -35,7 +35,7 @@ export class MetadataCollector {
          * Maps a tag type to a priority
          */
         this.originPriority = {};
-        this.tagMapper = new CombinedTagMapper();
+        this.tagMapper = getCombinedTagMapper();
         this.opts = opts;
         let priority = 1;
         for (const tagType of TagPriority) {
--- a/lib/common/CombinedTagMapper.d.ts
+++ b/lib/common/CombinedTagMapper.d.ts
@@ -2,6 +2,11 @@ import type { IGenericTag, TagType } from './GenericTagTypes.js';
 import type { IGenericTagMapper } from './GenericTagMapper.js';
 import type { ITag } from '../type.js';
 import type { INativeMetadataCollector } from './MetadataCollector.js';
+/**
+ * Return the shared combined tag mapper. The individual tag mappers are
+ * stateless, so a single instance can serve every parsed file.
+ */
+export declare function getCombinedTagMapper(): CombinedTagMapper;
 export declare class CombinedTagMapper {
     tagMappers: {
```

The published package is compiled from TypeScript, so the same two hunks
belong in `lib/common/CombinedTagMapper.ts` and
`lib/common/MetadataCollector.ts` (plus the export in the generated `.d.ts`).
